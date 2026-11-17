import crypto from 'node:crypto';
import { Hono } from 'hono';
import { get, run, transaction } from '../db.ts';
import { nowISO } from '../lib/dates.ts';
import { HttpError, errorBody } from '../lib/errors.ts';
import { enqueueMessage, type ConversationDeps } from '../services/conversation.ts';

/**
 * Webhook da WhatsApp Cloud API (Meta).
 *
 * GET  /api/webhooks/whatsapp — desafio de verificação (hub.verify_token).
 * POST /api/webhooks/whatsapp — mensagens e status de entrega. A assinatura
 *   `X-Hub-Signature-256` (HMAC SHA-256 do corpo cru com o app secret) é
 *   obrigatória. Grava e responde 200 na hora; a resposta ao cliente sai pela fila.
 */

export const WEBHOOK_MAX_BYTES = 1024 * 1024;

type WaMessage = {
  from?: string;
  id?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  image?: { id?: string; caption?: string; mime_type?: string };
  interactive?: { type?: string; button_reply?: { id?: string; title?: string }; list_reply?: { id?: string; title?: string } };
  button?: { text?: string; payload?: string };
};
type WaStatus = { id?: string; status?: string };
type WaValue = {
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
  messages?: WaMessage[];
  statuses?: WaStatus[];
};
type WaPayload = { object?: string; entry?: { changes?: { field?: string; value?: WaValue }[] }[] };

const STATUS_MAP: Record<string, 'enviada' | 'entregue' | 'lida' | 'falhou'> = {
  sent: 'enviada',
  delivered: 'entregue',
  read: 'lida',
  failed: 'falhou',
};
const STATUS_RANK: Record<string, number> = { enviada: 1, entregue: 2, lida: 3, falhou: 4 };

export function verifySignature(appSecret: string, raw: Uint8Array, header: string | undefined): boolean {
  if (!appSecret || !header?.startsWith('sha256=')) return false;
  const expected = crypto.createHmac('sha256', appSecret).update(raw).digest();
  const given = Buffer.from(header.slice('sha256='.length), 'hex');
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

/** Converte a mensagem da Meta para as colunas de `wa_messages`. */
function normalize(m: WaMessage) {
  switch (m.type) {
    case 'text':
      return { type: 'text', body: m.text?.body ?? '', payload: null, mediaId: null };
    case 'image':
      return { type: 'image', body: m.image?.caption ?? null, payload: null, mediaId: m.image?.id ?? null };
    case 'interactive': {
      const reply = m.interactive?.button_reply ?? m.interactive?.list_reply;
      return { type: 'interactive', body: reply?.title ?? null, payload: reply?.id ?? null, mediaId: null };
    }
    case 'button': // resposta rápida de um modelo (template)
      return { type: 'interactive', body: m.button?.text ?? null, payload: m.button?.payload ?? null, mediaId: null };
    default:
      return { type: 'outro', body: `[${m.type ?? 'desconhecido'}]`, payload: null, mediaId: null };
  }
}

export function whatsappWebhookRoutes(deps: ConversationDeps) {
  const { db, config } = deps;
  const app = new Hono();

  app.get('/', (c) => {
    const mode = c.req.query('hub.mode');
    const token = c.req.query('hub.verify_token');
    const challenge = c.req.query('hub.challenge') ?? '';
    const expected = config.whatsapp.verifyToken;
    if (
      mode === 'subscribe' &&
      expected &&
      token &&
      token.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected))
    ) {
      return c.text(challenge, 200);
    }
    return c.json(errorBody('verificacao_recusada', 'Token de verificação inválido.'), 403);
  });

  app.post('/', async (c) => {
    if (!config.whatsapp.appSecret) {
      throw new HttpError(503, 'whatsapp_nao_configurado', 'WHATSAPP_APP_SECRET não configurado.');
    }
    const raw = new Uint8Array(await c.req.arrayBuffer());
    if (!verifySignature(config.whatsapp.appSecret, raw, c.req.header('x-hub-signature-256'))) {
      throw new HttpError(401, 'assinatura_invalida', 'Assinatura do webhook inválida.');
    }
    let payload: WaPayload;
    try {
      payload = JSON.parse(new TextDecoder().decode(raw)) as WaPayload;
    } catch {
      throw new HttpError(400, 'json_invalido', 'O corpo da requisição não é um JSON válido.');
    }

    const toProcess: { contactId: number; messageId: number }[] = [];
    const now = nowISO();
    transaction(db, () => {
      for (const entry of payload.entry ?? []) {
        for (const change of entry.changes ?? []) {
          const value = change.value;
          if (!value) continue;
          const names = new Map((value.contacts ?? []).map((ct) => [ct.wa_id ?? '', ct.profile?.name ?? null]));

          for (const m of value.messages ?? []) {
            const phone = (m.from ?? '').replace(/\D/g, '');
            if (!phone || !m.id) continue;
            const profileName = names.get(m.from ?? '') ?? null;
            run(
              db,
              `INSERT INTO wa_contacts (phone, profile_name, last_inbound_at, created_at) VALUES (?, ?, ?, ?)
               ON CONFLICT(phone) DO UPDATE SET last_inbound_at = excluded.last_inbound_at,
                 profile_name = COALESCE(excluded.profile_name, wa_contacts.profile_name)`,
              phone, profileName, now, now,
            );
            const contactId = get<{ id: number }>(db, 'SELECT id FROM wa_contacts WHERE phone = ?', phone)!.id;
            const n = normalize(m);
            // A Meta reenvia o mesmo evento: o id único torna a gravação idempotente.
            const res = run(
              db,
              `INSERT INTO wa_messages (contact_id, wa_message_id, direction, author, type, body, payload, media_id, status, created_at)
               VALUES (?, ?, 'in', 'cliente', ?, ?, ?, ?, 'recebida', ?)
               ON CONFLICT(wa_message_id) DO NOTHING`,
              contactId, m.id, n.type, n.body, n.payload, n.mediaId, now,
            );
            if (res.changes > 0) toProcess.push({ contactId, messageId: Number(res.lastInsertRowid) });
          }

          for (const s of value.statuses ?? []) {
            const status = STATUS_MAP[s.status ?? ''];
            if (!s.id || !status) continue;
            const current = get<{ status: string }>(db, `SELECT status FROM wa_messages WHERE wa_message_id = ? AND direction = 'out'`, s.id);
            // Status chegam fora de ordem: nunca volta de "lida" para "entregue".
            if (current && STATUS_RANK[status]! > (STATUS_RANK[current.status] ?? 0)) {
              run(db, 'UPDATE wa_messages SET status = ? WHERE wa_message_id = ?', status, s.id);
            }
          }
        }
      }
    });

    for (const t of toProcess) enqueueMessage(deps, t.contactId, t.messageId);
    return c.json({ ok: true });
  });

  return app;
}
