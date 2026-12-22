import fs from 'node:fs';
import { all, get, run, type DB } from '../db.ts';
import { addDays, nowISO, todayISO } from '../lib/dates.ts';
import { WATER_SNOOZE_MS, completeReminder, ownedWaterReminder, parseWaterPayload } from '../lib/reminders.ts';
import { ddmm, loadWeekPlan, weatherLine, weekPlanLines } from '../lib/weekPlan.ts';
import { PLAN_LIST, PLAN_TABLE, PLANS, planPrice, smallestPlanFor, type PlanId } from '../plans.ts';
import { MAX_MEDIA_BYTES, mimeOf, resolveMedia, saveMedia } from '../lib/media.ts';
import type { KeyedQueue } from '../lib/queue.ts';
import type { Config } from '../config.ts';
import type { AssistantTurn, ImageMediaType } from './assistant.ts';
import {
  CONSENT_ACCEPT,
  CONSENT_DECLINE,
  contactSnapshot,
  createToolExecutor,
  loadContact,
  localPhoneCandidates,
  type ToolExecutor,
} from './assistantTools.ts';
import type { Services } from './index.ts';
import type { WaButton } from './whatsapp.ts';
import { MediaTooLargeError } from './whatsapp.ts';

/**
 * Processa as mensagens recebidas, uma por vez por contato:
 * consentimento LGPD → (foto) → IA com ferramentas → resposta pelo WhatsApp.
 * Tudo o que entra e sai fica em `wa_messages`.
 */

export interface ConversationDeps {
  db: DB;
  config: Config;
  services: Services;
  queue: KeyedQueue;
}

const HISTORY_LIMIT = 20;
const IMAGE_TYPES = new Set<ImageMediaType>(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

type MessageRow = {
  id: number;
  contactId: number;
  waMessageId: string | null;
  direction: 'in' | 'out';
  author: 'cliente' | 'ia' | 'equipe';
  type: 'text' | 'image' | 'interactive' | 'template' | 'outro';
  body: string | null;
  payload: string | null;
  mediaId: string | null;
  mediaPath: string | null;
  processedAt: string | null;
};

const MESSAGE_COLS = `id, contact_id AS contactId, wa_message_id AS waMessageId, direction, author, type, body, payload,
  media_id AS mediaId, media_path AS mediaPath, processed_at AS processedAt`;

/** Envia pelo WhatsApp e grava em `wa_messages` (com status `falhou` se der erro). */
export async function sendAndRecord(
  deps: Pick<ConversationDeps, 'db' | 'services'>,
  contactId: number,
  msg: { text: string; buttons?: WaButton[] },
  author: 'ia' | 'equipe',
  staffUserId: number | null = null,
): Promise<{ ok: boolean; id: number }> {
  const contact = loadContact(deps.db, contactId);
  let waId: string | null = null;
  let status: 'enviada' | 'falhou' = 'enviada';
  try {
    const res = msg.buttons
      ? await deps.services.whatsapp.sendButtons(contact.phone, msg.text, msg.buttons)
      : await deps.services.whatsapp.sendText(contact.phone, msg.text);
    waId = res.id;
  } catch (err) {
    console.error(`[whatsapp] falha ao enviar para o contato #${contactId}:`, err);
    status = 'falhou';
  }
  const res = run(
    deps.db,
    `INSERT INTO wa_messages (contact_id, wa_message_id, direction, author, type, body, payload, status, staff_user_id, created_at)
     VALUES (?, ?, 'out', ?, ?, ?, ?, ?, ?, ?)`,
    contactId,
    waId,
    author,
    msg.buttons ? 'interactive' : 'text',
    msg.text,
    msg.buttons ? msg.buttons.map((b) => b.id).join(',') : null,
    status,
    staffUserId,
    nowISO(),
  );
  return { ok: status === 'enviada', id: Number(res.lastInsertRowid) };
}

/** Liga o contato ao cliente que já se cadastrou pelo site com o mesmo número. */
function linkExistingCustomer(db: DB, contactId: number) {
  const contact = loadContact(db, contactId);
  if (contact.customerId) {
    const c = get<{ status: string }>(db, 'SELECT status FROM customers WHERE id = ?', contact.customerId);
    if (c?.status === 'ativo' && contact.stage !== 'cliente') run(db, `UPDATE wa_contacts SET stage = 'cliente' WHERE id = ?`, contactId);
    return;
  }
  const candidates = localPhoneCandidates(contact.phone);
  const customer = get<{ id: number; status: string; consentAt: string }>(
    db,
    `SELECT id, status, lgpd_consent_at AS consentAt FROM customers
      WHERE whatsapp IN (${candidates.map(() => '?').join(', ')}) AND status != 'cancelado' ORDER BY id DESC LIMIT 1`,
    ...candidates,
  );
  if (!customer) return;
  // O aceite da política no cadastro do site vale para o canal (mesma política).
  run(
    db,
    `UPDATE wa_contacts SET customer_id = ?, stage = ?, consent_at = COALESCE(consent_at, ?) WHERE id = ?`,
    customer.id,
    customer.status === 'ativo' ? 'cliente' : 'cadastro',
    customer.consentAt,
    contactId,
  );
}

function historyFor(db: DB, contactId: number, beforeId: number): AssistantTurn['history'] {
  const rows = all<MessageRow>(
    db,
    `SELECT ${MESSAGE_COLS} FROM wa_messages WHERE contact_id = ? AND id < ? ORDER BY id DESC LIMIT ?`,
    contactId,
    beforeId,
    HISTORY_LIMIT,
  ).reverse();
  return rows.map((m) => {
    if (m.direction === 'in') {
      const prefix = m.type === 'image' ? '[foto] ' : m.type === 'interactive' ? '[tocou o botão] ' : m.type === 'outro' ? '[áudio/arquivo] ' : '';
      return { role: 'user' as const, text: `${prefix}${m.body ?? ''}`.trim() || '[mensagem]' };
    }
    const prefix = m.author === 'equipe' ? '[resposta de uma sócia] ' : '';
    return { role: 'assistant' as const, text: `${prefix}${m.body ?? ''}`.trim() || '[mensagem]' };
  });
}

function contextText(db: DB, contactId: number): string {
  const today = todayISO();
  const weekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'America/Sao_Paulo' }).format(new Date());
  return [
    'Contexto do sistema (não é mensagem do cliente).',
    `Hoje: ${today} (${weekday}).`,
    'Dados atuais deste contato no banco da Plantabem:',
    JSON.stringify(contactSnapshot(db, contactId), null, 1),
  ].join('\n');
}

function consentPrompt(siteUrl: string): { text: string; buttons: WaButton[] } {
  return {
    text:
      'Oi! Eu sou a assistente da Plantabem, uma *inteligência artificial* que acompanha suas plantas. 🌿\n\n' +
      'Quando precisar, uma das sócias assume a conversa.\n\n' +
      'Para ver suas fotos e guardar a ficha das plantas, preciso do seu aceite à nossa política de privacidade:\n' +
      `${siteUrl}/privacidade\n\nVocê pode pedir para apagar seus dados quando quiser.`,
    buttons: [
      { id: CONSENT_ACCEPT, title: 'Aceito' },
      { id: CONSENT_DECLINE, title: 'Agora não' },
    ],
  };
}

const ONLY_TEXT_AND_PHOTO =
  'Por enquanto eu entendo só texto e foto. 🌿\n\nPode me mandar por escrito ou uma foto da planta?';
const FALLBACK_ERROR =
  'Tive um problema para responder agora.\n\nJá avisei a equipe, e uma das sócias continua com você por aqui.';
const PHOTO_TOO_BIG = 'Essa foto ficou grande demais para eu abrir. 🌿\n\nPode mandar de novo pelo próprio WhatsApp, sem enviar como documento?';
const HANDOFF_NOTICE = 'Vou passar sua mensagem para uma das sócias, que continua com você por aqui.';

const PHOTO_WINDOW_MS = 30 * 60 * 1000;
const MAX_PHOTOS_PER_ROUND = 3;

/**
 * Fotos que a IA avalia nesta rodada: a atual e até 2 enviadas pelo mesmo contato nos últimos
 * 30 minutos que ainda não entraram em nenhum diagnóstico. A atual vem por último.
 */
function roundPhotos(db: DB, contactId: number, messageId: number, current: string | null): string[] {
  if (!current) return [];
  const used = new Set<string>();
  for (const d of all<{ mediaPaths: string }>(db, 'SELECT media_paths AS mediaPaths FROM wa_diagnoses WHERE contact_id = ?', contactId)) {
    for (const p of JSON.parse(d.mediaPaths) as string[]) used.add(p);
  }
  const since = new Date(Date.now() - PHOTO_WINDOW_MS).toISOString();
  const earlier = all<{ mediaPath: string }>(
    db,
    `SELECT media_path AS mediaPath FROM wa_messages
      WHERE contact_id = ? AND id < ? AND direction = 'in' AND type = 'image' AND media_path IS NOT NULL AND created_at >= ?
      ORDER BY id DESC LIMIT 10`,
    contactId,
    messageId,
    since,
  )
    .map((r) => r.mediaPath)
    .filter((p) => !used.has(p))
    .slice(0, MAX_PHOTOS_PER_ROUND - 1)
    .reverse();
  return [...earlier, current];
}

/**
 * A semana dia a dia das plantas que acabaram de ganhar rotina, com o clima da cidade.
 * Mensagem do sistema (sempre no mesmo formato), enviada logo depois da resposta da IA.
 * No teste grátis: só os primeiros dias e a oferta da semana completa, já com o link de pagamento.
 */
export async function weekMessage(
  deps: Pick<ConversationDeps, 'db' | 'services' | 'config'>,
  contactId: number,
  plantIds: number[],
): Promise<{ text: string; offer: boolean } | null> {
  const contact = loadContact(deps.db, contactId);
  if (!contact.customerId) return null;
  const plan = await loadWeekPlan(deps.db, deps.services.weather, contact.customerId, todayISO(), { plantIds });
  const names = plan.plants.map((p) => p.nickname);
  if (!names.length) return null;
  const whose = names.length === 1 ? `da ${names[0]}` : 'das suas plantas';
  const title = plan.trial ? `*Os próximos ${plan.days.length} dias ${whose}* 🌿` : `*A semana ${whose}* 🌿`;
  const where = weatherLine(plan) ? `\n${weatherLine(plan)}` : '';
  const area = `O porquê de cada cuidado fica na sua área:\n${deps.config.siteUrl}/minha-area`;
  return { text: `${title}${where}\n\n${weekPlanLines(plan)}\n\n${area}`, offer: plan.trial };
}

const reais = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

const PLAN_BUTTON_PREFIX = 'plano_';

/**
 * A oferta do teste: os três planos (mensais) com preço e limite de plantas, um botão por plano.
 * `intro` abre a mensagem (ex.: o lembrete do dia seguinte).
 */
export function planOffer(intro?: string): { text: string; buttons: WaButton[] } {
  const lines = PLAN_LIST.map((pl) => `• *${pl.name}*: R$ ${reais(pl.prices.mensal)} por mês, cadastra até ${pl.maxPlants} plantas`);
  const head = 'Quem assina recebe todo domingo a *semana completa*, dia a dia e ajustada ao clima. Sem fidelidade.\n\nEscolha o seu plano:';
  return {
    text: [intro, head, lines.join('\n')].filter(Boolean).join('\n\n'),
    buttons: PLAN_LIST.map((pl) => ({ id: `${PLAN_BUTTON_PREFIX}${pl.id}`, title: `${pl.name} · R$ ${reais(pl.prices.mensal)}` })),
  };
}

function planFromPayload(payload: string | null): PlanId | null {
  if (!payload?.startsWith(PLAN_BUTTON_PREFIX)) return null;
  const id = payload.slice(PLAN_BUTTON_PREFIX.length);
  return (PLANS as readonly string[]).includes(id) ? (id as PlanId) : null;
}

/**
 * Toque num botão de plano: grava o plano (mensal) e responde com o link de pagamento, sem a IA.
 * Devolve false quando não se aplica (sem cadastro ou já assinante): aí a conversa segue com a IA.
 */
async function answerPlanChoice(deps: ConversationDeps, contactId: number, planId: PlanId): Promise<boolean> {
  const { db, services } = deps;
  const contact = loadContact(db, contactId);
  if (!contact.customerId) return false;
  const customer = get<{ name: string; email: string | null; whatsapp: string; status: string }>(
    db, 'SELECT name, email, whatsapp, status FROM customers WHERE id = ?', contact.customerId,
  );
  if (customer?.status !== 'aguardando_pagamento') return false;

  const plan = PLAN_TABLE[planId];
  const plants = get<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM plants WHERE customer_id = ?', contact.customerId)!.n;
  if (plants > plan.maxPlants) {
    const next = smallestPlanFor(plants);
    if (!next) return false;
    const text =
      `O plano ${plan.name} cadastra até ${plan.maxPlants} plantas e você já tem ${plants}.\n\n` +
      `Para você serve o plano *${next.name}*:\n• R$ ${reais(next.prices.mensal)} por mês\n• até ${next.maxPlants} plantas`;
    await sendAndRecord(deps, contactId, { text }, 'ia');
    return true;
  }

  const amount = planPrice(planId, 'mensal');
  run(db, 'UPDATE customers SET plan = ?, cycle = ?, updated_at = ? WHERE id = ?', planId, 'mensal', nowISO(), contact.customerId);
  run(db, `UPDATE wa_contacts SET stage = 'cadastro' WHERE id = ?`, contactId);
  let url = '';
  try {
    url = (
      await services.payment.createCheckout({
        customerId: contact.customerId, name: customer.name, email: customer.email, whatsapp: customer.whatsapp,
        plan: planId, cycle: 'mensal', amountCents: amount,
      })
    ).url;
  } catch (err) {
    console.error(`[pagamento] sem link para o cliente #${contact.customerId}:`, err);
  }
  const head = `*Plano ${plan.name}*\n• R$ ${reais(amount)} por mês\n• até ${plan.maxPlants} plantas\n• sem fidelidade`;
  if (url) {
    await sendAndRecord(deps, contactId, { text: `${head}\n\nPara assinar:\n${url}` }, 'ia');
  } else {
    run(db, `UPDATE wa_contacts SET needs_human = 1, handoff_reason = COALESCE(handoff_reason, 'link de pagamento indisponível') WHERE id = ?`, contactId);
    await sendAndRecord(deps, contactId, { text: `${head}\n\nO link de pagamento não saiu agora. Já avisei a equipe, e uma das sócias envia por aqui.` }, 'ia');
  }
  return true;
}

/**
 * Toque num botão do lembrete de rega ("Já reguei" / "Me lembra mais tarde"): o servidor responde,
 * sem a IA. O id do botão vem do cliente, então a rotina só vale se for de uma planta dele.
 * Devolve false quando não se aplica: aí a conversa segue com a IA.
 */
async function answerWaterReply(deps: ConversationDeps, contactId: number, payload: string | null): Promise<boolean> {
  const reply = parseWaterPayload(payload);
  if (!reply) return false;
  const { db } = deps;
  const contact = loadContact(db, contactId);
  if (!contact.customerId) return false;
  const r = ownedWaterReminder(db, contact.customerId, reply.reminderId);
  if (!r) return false;

  const today = todayISO();
  if (r.doneAt === today) {
    await sendAndRecord(deps, contactId, { text: `A rega de hoje de ${r.nickname} já está anotada. 🌱` }, 'ia');
  } else if (reply.action === 'done') {
    completeReminder(db, r);
    const next = r.frequencyDays ? `\n\nPróxima rega: ${ddmm(addDays(today, r.frequencyDays))}.` : '';
    await sendAndRecord(deps, contactId, { text: `Anotado! ${r.nickname} regada hoje. 🌱${next}` }, 'ia');
  } else {
    run(db, 'UPDATE reminders SET water_snooze_until = ? WHERE id = ?', new Date(Date.now() + WATER_SNOOZE_MS).toISOString(), r.id);
    await sendAndRecord(deps, contactId, { text: `Combinado! Volto a te lembrar de ${r.nickname} daqui a umas 2 horas. 💧` }, 'ia');
  }
  return true;
}

async function processMessage(deps: ConversationDeps, messageId: number): Promise<void> {
  const { db, services, config } = deps;
  const msg = get<MessageRow>(db, `SELECT ${MESSAGE_COLS} FROM wa_messages WHERE id = ?`, messageId);
  if (!msg || msg.direction !== 'in' || msg.processedAt) return;

  const markHuman = (reason: string) =>
    run(db, 'UPDATE wa_contacts SET needs_human = 1, handoff_reason = COALESCE(handoff_reason, ?) WHERE id = ?', reason, msg.contactId);

  try {
    linkExistingCustomer(db, msg.contactId);
    if (msg.waMessageId) services.whatsapp.markRead(msg.waMessageId).catch(() => {});
    let contact = loadContact(db, msg.contactId);

    // Com uma sócia: a IA fica em silêncio até a equipe devolver a conversa.
    if (contact.needsHuman) return;

    if (msg.type === 'outro') {
      await sendAndRecord(deps, contact.id, { text: ONLY_TEXT_AND_PHOTO }, 'ia');
      return;
    }

    if (!contact.consentAt) {
      if (msg.payload === CONSENT_ACCEPT) {
        run(db, 'UPDATE wa_contacts SET consent_at = ? WHERE id = ?', nowISO(), contact.id);
        contact = loadContact(db, contact.id);
      } else if (msg.payload === CONSENT_DECLINE) {
        await sendAndRecord(
          deps,
          contact.id,
          { text: 'Tudo bem! Sem o aceite eu não consigo ver suas fotos nem guardar nada.\n\nSe mudar de ideia, é só mandar um oi.' },
          'ia',
        );
        return;
      } else {
        // Nada vai para a IA antes do aceite.
        await sendAndRecord(deps, contact.id, consentPrompt(config.siteUrl), 'ia');
        return;
      }
    }

    // Botão do lembrete de rega: o servidor anota ou agenda o novo lembrete, sem gastar a IA.
    if (msg.type === 'interactive' && (await answerWaterReply(deps, contact.id, msg.payload))) return;

    // Botão de plano da oferta: o servidor responde com o link, sem gastar a IA.
    const chosenPlan = msg.type === 'interactive' ? planFromPayload(msg.payload) : null;
    if (chosenPlan && (await answerPlanChoice(deps, contact.id, chosenPlan))) return;

    // Foto: baixa da Meta e guarda em disco (só depois do aceite).
    let mediaPath = msg.mediaPath;
    if (msg.type === 'image' && msg.mediaId && !mediaPath) {
      try {
        const media = await services.whatsapp.downloadMedia(msg.mediaId);
        if (media.bytes.length > MAX_MEDIA_BYTES) throw new MediaTooLargeError();
        mediaPath = saveMedia(config.mediaDir, contact.id, msg.waMessageId ?? `m${msg.id}`, media.bytes, media.mimeType);
        run(db, 'UPDATE wa_messages SET media_path = ? WHERE id = ?', mediaPath, msg.id);
      } catch (err) {
        if (!(err instanceof MediaTooLargeError)) throw err;
        await sendAndRecord(deps, contact.id, { text: PHOTO_TOO_BIG }, 'ia');
        return;
      }
    }

    // Várias fotos em sequência valem uma resposta só: se já chegou outra foto deste contato
    // esperando na fila, esta só fica guardada e quem responde é a última.
    if (msg.type === 'image' && mediaPath) {
      const newer = get<{ id: number }>(
        db,
        `SELECT id FROM wa_messages
          WHERE contact_id = ? AND id > ? AND direction = 'in' AND type = 'image' AND processed_at IS NULL LIMIT 1`,
        contact.id,
        msg.id,
      );
      if (newer) return;
    }

    const mediaPaths = roundPhotos(db, contact.id, msg.id, mediaPath);
    const images: AssistantTurn['message']['images'] = [];
    for (const rel of mediaPaths) {
      const mediaType = mimeOf(rel) as ImageMediaType;
      if (!IMAGE_TYPES.has(mediaType)) continue;
      try {
        images.push({ mediaType, base64: fs.readFileSync(resolveMedia(config.mediaDir, rel)).toString('base64') });
      } catch {
        // arquivo apagado (ex.: pedido LGPD): segue sem essa foto
      }
    }

    const turn: AssistantTurn = {
      context: contextText(db, contact.id),
      history: historyFor(db, contact.id, msg.id),
      message: { text: msg.type === 'interactive' ? `[tocou o botão] ${msg.body ?? ''}` : msg.body, images },
    };
    const baseTools = createToolExecutor({
      db,
      payment: services.payment,
      weather: services.weather,
      contactId: contact.id,
      inbound: { waMessageId: msg.waMessageId, mediaPath, mediaPaths },
    });
    // Plantas que ganharam (ou mudaram) a rotina nesta rodada: depois da resposta, vai a semana delas.
    const routineChanged = new Set<number>();
    const tools: ToolExecutor = async (name, input) => {
      const out = await baseTools(name, input);
      if (out.ok && name === 'definir_cuidados') routineChanged.add(Number((input as { planta_id: number }).planta_id));
      return out;
    };
    const result = await services.assistant.respond(turn, tools);

    const now = nowISO();
    for (const u of result.usage) {
      run(
        db,
        `INSERT INTO ai_runs (contact_id, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        contact.id, u.model, u.inputTokens, u.outputTokens, u.cacheReadTokens, u.cacheWriteTokens, now,
      );
    }

    if (result.text) await sendAndRecord(deps, contact.id, { text: result.text }, 'ia');
    if (routineChanged.size && !result.refused) {
      const week = await weekMessage(deps, contact.id, [...routineChanged]);
      if (week) {
        const sent = await sendAndRecord(deps, contact.id, { text: week.text }, 'ia');
        if (sent.ok && week.offer) {
          const offered = await sendAndRecord(deps, contact.id, planOffer(), 'ia');
          if (offered.ok) run(db, 'UPDATE wa_contacts SET offer_sent_at = COALESCE(offer_sent_at, ?) WHERE id = ?', nowISO(), contact.id);
        }
      }
    }
    if (result.refused) {
      markHuman('a IA não respondeu');
      if (!result.text) await sendAndRecord(deps, contact.id, { text: HANDOFF_NOTICE }, 'ia');
    }
  } catch (err) {
    console.error(`[conversa] erro na mensagem #${messageId}:`, err);
    markHuman('erro ao responder');
    await sendAndRecord(deps, msg.contactId, { text: FALLBACK_ERROR }, 'ia').catch(() => {});
  } finally {
    run(db, 'UPDATE wa_messages SET processed_at = ? WHERE id = ?', nowISO(), messageId);
  }
}

export function enqueueMessage(deps: ConversationDeps, contactId: number, messageId: number) {
  deps.queue.enqueue(contactId, () => processMessage(deps, messageId));
}

/** Ao subir, retoma as mensagens que chegaram e não foram tratadas. */
export function resumePending(deps: ConversationDeps) {
  const pending = all<{ id: number; contactId: number }>(
    deps.db,
    `SELECT id, contact_id AS contactId FROM wa_messages WHERE direction = 'in' AND processed_at IS NULL ORDER BY id`,
  );
  for (const m of pending) enqueueMessage(deps, m.contactId, m.id);
  if (pending.length) console.info(`[conversa] retomando ${pending.length} mensagem(ns) pendente(s)`);
}
