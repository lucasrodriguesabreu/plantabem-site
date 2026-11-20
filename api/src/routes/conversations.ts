import fs from 'node:fs';
import { Hono } from 'hono';
import { z } from 'zod';
import { all, get, run, transaction, type DB } from '../db.ts';
import { HttpError, notFound, parseId, parseJson, parseQuery } from '../lib/errors.ts';
import { deleteContactMedia, deleteMediaFile, mimeOf, resolveMedia } from '../lib/media.ts';
import { sendAndRecord, type ConversationDeps } from '../services/conversation.ts';
import type { AppEnv } from '../types.ts';

/** A Meta só aceita texto livre até 24 h depois da última mensagem do cliente. */
const WINDOW_MS = 24 * 60 * 60 * 1000;

const listQuery = z.object({
  needsHuman: z.enum(['0', '1']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
const replyInput = z.object({
  text: z.string({ error: 'Escreva a resposta.' }).trim().min(1, 'Escreva a resposta.').max(4000, 'Máximo de 4000 caracteres.'),
});

export const CONTACT_COLS = `
  w.id, w.phone, w.profile_name AS profileName, w.customer_id AS customerId, w.stage,
  w.free_diagnosis_at AS freeDiagnosisAt, w.consent_at AS consentAt, w.last_inbound_at AS lastInboundAt,
  w.needs_human AS needsHuman, w.handoff_reason AS handoffReason, w.created_at AS createdAt`;

const contactOut = <T extends { needsHuman: number; lastInboundAt: string | null }>(row: T) => ({
  ...(row as Omit<T, 'needsHuman'>),
  needsHuman: row.needsHuman === 1,
  windowOpen: row.lastInboundAt ? Date.now() - Date.parse(row.lastInboundAt) < WINDOW_MS : false,
});

/**
 * Exclusão LGPD do canal: mensagens, contatos e os arquivos de foto em disco.
 * Chamada pela exclusão do cliente e pela exclusão de um contato avulso.
 */
export function purgeContacts(db: DB, mediaDir: string, contactIds: number[], plantPhotoPaths: string[] = []) {
  if (contactIds.length) {
    const marks = contactIds.map(() => '?').join(', ');
    run(db, `DELETE FROM wa_messages WHERE contact_id IN (${marks})`, ...contactIds);
    run(db, `DELETE FROM wa_contacts WHERE id IN (${marks})`, ...contactIds);
  }
  // Arquivos só depois do banco: se o DELETE falhar, nada some do disco.
  return () => {
    for (const id of contactIds) deleteContactMedia(mediaDir, id);
    for (const rel of plantPhotoPaths) deleteMediaFile(mediaDir, rel);
  };
}

/** Rotas da equipe para as conversas do WhatsApp (montadas atrás do requireStaff). */
export function conversationRoutes(deps: ConversationDeps) {
  const { db, config } = deps;
  const app = new Hono<AppEnv>();

  const loadContact = (id: number) => {
    const row = get<{ needsHuman: number; lastInboundAt: string | null; customerId: number | null }>(
      db,
      `SELECT ${CONTACT_COLS} FROM wa_contacts w WHERE w.id = ?`,
      id,
    );
    if (!row) throw notFound('Contato');
    return contactOut(row);
  };

  /** Contatos, os que "precisam de pessoa" primeiro. `?needsHuman=1` filtra. */
  app.get('/contacts', (c) => {
    const { needsHuman, limit } = parseQuery(c, listQuery);
    const items = all<{ needsHuman: number; lastInboundAt: string | null }>(
      db,
      `SELECT ${CONTACT_COLS}, cu.name AS customerName,
              (SELECT m.body FROM wa_messages m WHERE m.contact_id = w.id ORDER BY m.id DESC LIMIT 1) AS lastMessage
         FROM wa_contacts w LEFT JOIN customers cu ON cu.id = w.customer_id
        ${needsHuman ? 'WHERE w.needs_human = ?' : ''}
        ORDER BY w.needs_human DESC, w.last_inbound_at DESC, w.id DESC
        LIMIT ?`,
      ...(needsHuman ? [Number(needsHuman)] : []),
      limit,
    ).map(contactOut);
    return c.json({ items });
  });

  app.get('/contacts/:id/messages', (c) => {
    const id = parseId(c);
    const contact = loadContact(id);
    const messages = all<{ mediaPath: string | null; id: number }>(
      db,
      `SELECT m.id, m.direction, m.author, m.type, m.body, m.status, m.media_path AS mediaPath,
              m.created_at AS createdAt, s.name AS staffName
         FROM wa_messages m LEFT JOIN staff_users s ON s.id = m.staff_user_id
        WHERE m.contact_id = ? ORDER BY m.id DESC LIMIT 300`,
      id,
    )
      .reverse()
      .map(({ mediaPath, ...m }) => ({ ...m, mediaUrl: mediaPath ? `/api/whatsapp/messages/${m.id}/media` : null }));
    // Diagnósticos da IA (inclusive o grátis, sem planta), com as fotos avaliadas.
    const photoMessage = new Map(
      all<{ id: number; mediaPath: string }>(
        db,
        `SELECT id, media_path AS mediaPath FROM wa_messages WHERE contact_id = ? AND direction = 'in' AND media_path IS NOT NULL`,
        id,
      ).map((r) => [r.mediaPath, r.id]),
    );
    const diagnoses = all<{ mediaPaths: string }>(
      db,
      `SELECT d.id, d.plant_id AS plantId, pl.nickname AS plantNickname, d.health, d.toxicity, d.title, d.guidance,
              d.media_paths AS mediaPaths, d.created_at AS createdAt
         FROM wa_diagnoses d LEFT JOIN plants pl ON pl.id = d.plant_id
        WHERE d.contact_id = ? ORDER BY d.id DESC LIMIT 50`,
      id,
    ).map(({ mediaPaths, ...d }) => ({
      ...d,
      photoUrls: (JSON.parse(mediaPaths) as string[]).flatMap((p) => (photoMessage.has(p) ? [`/api/whatsapp/messages/${photoMessage.get(p)}/media`] : [])),
    }));
    return c.json({ contact, messages, diagnoses });
  });

  /** Resposta de uma sócia: sai pelo WhatsApp e fica gravada com author = 'equipe'. */
  app.post('/contacts/:id/reply', async (c) => {
    const id = parseId(c);
    const { text } = await parseJson(c, replyInput);
    const contact = loadContact(id);
    if (!contact.windowOpen) {
      throw new HttpError(
        409,
        'fora_da_janela',
        'Passaram 24 h desde a última mensagem do cliente: a Meta só permite um modelo aprovado agora.',
      );
    }
    const staff = c.get('staff');
    const sent = await sendAndRecord(deps, id, { text }, 'equipe', staff.id);
    if (!sent.ok) throw new HttpError(502, 'envio_falhou', 'O WhatsApp recusou o envio. Tente de novo em instantes.');
    return c.json({ ok: true, messageId: sent.id }, 201);
  });

  /** A sócia assume: a IA para de responder este contato. */
  app.post('/contacts/:id/takeover', (c) => {
    const id = parseId(c);
    loadContact(id);
    run(db, `UPDATE wa_contacts SET needs_human = 1, handoff_reason = COALESCE(handoff_reason, 'assumido pela equipe') WHERE id = ?`, id);
    return c.json({ contact: loadContact(id) });
  });

  /** Devolve a conversa para a IA. */
  app.post('/contacts/:id/handback', (c) => {
    const id = parseId(c);
    loadContact(id);
    run(db, 'UPDATE wa_contacts SET needs_human = 0, handoff_reason = NULL WHERE id = ?', id);
    return c.json({ contact: loadContact(id) });
  });

  /** Exclusão LGPD de um contato (ex.: quem fez só o teste grátis). Não apaga o cadastro de cliente. */
  app.delete('/contacts/:id', (c) => {
    const id = parseId(c);
    loadContact(id);
    const removeFiles = transaction(db, () => purgeContacts(db, config.mediaDir, [id]));
    removeFiles();
    console.info(`[lgpd] contato de WhatsApp #${id} apagado por staff #${c.get('staff').id}`);
    return c.json({ ok: true, deleted: id });
  });

  const sendFile = (rel: string) => {
    const abs = resolveMedia(config.mediaDir, rel);
    if (!fs.existsSync(abs)) throw notFound('Arquivo');
    return new Response(fs.readFileSync(abs), {
      headers: { 'Content-Type': mimeOf(rel), 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' },
    });
  };

  app.get('/messages/:id/media', (c) => {
    const row = get<{ mediaPath: string | null }>(db, 'SELECT media_path AS mediaPath FROM wa_messages WHERE id = ?', parseId(c));
    if (!row?.mediaPath) throw notFound('Foto');
    return sendFile(row.mediaPath);
  });

  app.get('/photos/:id', (c) => {
    const row = get<{ mediaPath: string }>(db, 'SELECT media_path AS mediaPath FROM plant_photos WHERE id = ?', parseId(c));
    if (!row) throw notFound('Foto');
    return sendFile(row.mediaPath);
  });

  return app;
}

