import { all, get, run } from '../db.ts';
import { nowISO, todayISO } from '../lib/dates.ts';
import { loadWeekPlan, weatherLine, weekPlanLines, weekPlanSummary, ddmm, type WeekPlan } from '../lib/weekPlan.ts';
import { WEEKDAYS, type Weekday } from '../types.ts';
import { findWaContactByPhone } from './assistantTools.ts';
import { sendAndRecord, type ConversationDeps } from './conversation.ts';
import { weekTemplate, type TemplateMessage } from './templates.ts';
import { WhatsAppApiError, toWaNumber } from './whatsapp.ts';

/**
 * Aviso semanal: todo domingo (a partir das 9 h, horário de São Paulo), para todos os
 * clientes ativos, a semana dia a dia de cada planta com a previsão do tempo da cidade.
 * A coluna `customers.notice_day` não manda mais no envio (decisão de 25/11/2026: domingo
 * para todos, por enquanto). Dentro da janela de 24 h da Meta vai texto
 * completo; fora dela, o modelo em blocos (`templates.ts`) ou, enquanto ele não estiver aprovado,
 * o modelo de uma linha (`WHATSAPP_NOTICE_TEMPLATE`; `off` desliga os dois).
 * Chamado de hora em hora pelo cron (`POST /api/internal/notices/run`).
 */

const WINDOW_MS = 24 * 60 * 60 * 1000;
const START_HOUR = 9;
const TZ = 'America/Sao_Paulo';

/** Dia do aviso, igual para todos. */
export const NOTICE_DAY: Weekday = 'dom';

export interface NoticeResult {
  sent: number;
  skipped: number;
  failed: number;
}

type DueRow = {
  customerId: number;
  name: string;
  whatsapp: string;
  consentAt: string | null;
  lastNoticeAt: string | null;
  contactId: number | null;
  phone: string | null;
  lastInboundAt: string | null;
  paused: number | null;
};

/** Dia da semana (seg…dom) e hora em São Paulo. */
export function saoPauloClock(now: Date): { weekday: Weekday; hour: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const wd = parts.find((p) => p.type === 'weekday')!.value; // Mon, Tue, ...
  const map: Record<string, Weekday> = { Mon: 'seg', Tue: 'ter', Wed: 'qua', Thu: 'qui', Fri: 'sex', Sat: 'sab', Sun: 'dom' };
  return { weekday: map[wd] ?? WEEKDAYS[0], hour: Number(parts.find((p) => p.type === 'hour')!.value) };
}

/** Texto completo, para dentro da janela de 24 h. */
export function noticeText(firstName: string, plan: WeekPlan, siteUrl: string): string {
  const tasks = plan.days.reduce((n, d) => n + d.tasks.length, 0);
  if (!tasks) {
    return `Oi, ${firstName}! 🌿\n\nEsta semana não há cuidado marcado nas suas plantas.\n\nQue tal mandar uma foto nova de cada uma? Assim eu acompanho como estão.`;
  }
  const where = weatherLine(plan);
  return [
    `Oi, ${firstName}! 🌿`,
    `*Sua semana de ${ddmm(plan.from)} a ${ddmm(plan.to)}*${where ? `\n${where}` : ''}`,
    weekPlanLines(plan),
    'Quando fizer, é só me contar.',
    `O porquê de cada cuidado fica na sua área:\n${siteUrl}/minha-area`,
  ].join('\n\n');
}

export async function runWeeklyNotices(deps: ConversationDeps, now: Date = new Date()): Promise<NoticeResult> {
  const { db, services, config } = deps;
  const result: NoticeResult = { sent: 0, skipped: 0, failed: 0 };
  const clock = saoPauloClock(now);
  if (clock.weekday !== NOTICE_DAY || clock.hour < START_HOUR) return result;
  const today = todayISO(now);

  const due = all<DueRow>(
    db,
    `SELECT cu.id AS customerId, cu.name, cu.whatsapp, cu.lgpd_consent_at AS consentAt, cu.last_notice_at AS lastNoticeAt,
            w.id AS contactId, w.phone, w.last_inbound_at AS lastInboundAt, w.paused_notices AS paused
       FROM customers cu LEFT JOIN wa_contacts w ON w.customer_id = cu.id
      WHERE cu.status = 'ativo'
      ORDER BY cu.id`,
  );

  for (const row of due) {
    if (row.lastNoticeAt && todayISO(new Date(row.lastNoticeAt)) === today) { result.skipped++; continue; }

    // Cadastro do site ainda sem conversa ligada: se o cliente já escreveu (com ou sem
    // o nono dígito, como a Meta informar), liga aquela conversa — é a janela dela que vale.
    let contactId = row.contactId;
    let lastInboundAt = row.lastInboundAt;
    let paused = row.paused;
    if (contactId === null) {
      const existing = findWaContactByPhone(db, row.whatsapp);
      if (existing) {
        // O número já tem conversa, ligada a outro cadastro: não mexe.
        if (existing.customerId !== null && existing.customerId !== row.customerId) { result.skipped++; continue; }
        run(db, 'UPDATE wa_contacts SET customer_id = ? WHERE id = ?', row.customerId, existing.id);
        const linked = get<{ lastInboundAt: string | null; paused: number }>(
          db,
          'SELECT last_inbound_at AS lastInboundAt, paused_notices AS paused FROM wa_contacts WHERE id = ?',
          existing.id,
        )!;
        contactId = existing.id;
        lastInboundAt = linked.lastInboundAt;
        paused = linked.paused;
      }
    }
    if (paused) { result.skipped++; continue; }

    const windowOpen = lastInboundAt ? now.getTime() - Date.parse(lastInboundAt) < WINDOW_MS : false;
    if (!windowOpen && !config.noticeTemplate) { result.skipped++; continue; }

    // Cliente do site que nunca escreveu: o contato nasce aqui, com o aceite do cadastro.
    if (contactId === null) {
      contactId = Number(
        run(
          db,
          `INSERT INTO wa_contacts (phone, profile_name, customer_id, stage, consent_at, created_at) VALUES (?, ?, ?, 'cliente', ?, ?)`,
          toWaNumber(row.whatsapp), row.name, row.customerId, row.consentAt, nowISO(),
        ).lastInsertRowid,
      );
    }

    const plan = await loadWeekPlan(db, services.weather, row.customerId, today);
    const firstName = row.name.trim().split(/\s+/)[0] || 'tudo bem';
    let ok: boolean;
    if (windowOpen) {
      ok = (await sendAndRecord(deps, contactId, { text: noticeText(firstName, plan, config.siteUrl) }, 'ia')).ok;
    } else {
      ok = await sendTemplateAndRecord(deps, contactId, config.noticeTemplate, [firstName, weekPlanSummary(plan)], {
        preferred: weekTemplate(firstName, plan),
      });
    }
    if (ok) {
      run(db, 'UPDATE customers SET last_notice_at = ? WHERE id = ?', now.toISOString(), row.customerId);
      result.sent++;
    } else {
      result.failed++; // sem marcar: a próxima rodada tenta de novo
    }
  }
  if (result.sent || result.failed) console.info(`[aviso] enviados ${result.sent}, falhas ${result.failed}, pulados ${result.skipped}`);
  return result;
}

/** Erros 132xxx da Meta: modelo que não existe, em análise, pausado ou diferente do esperado. Nada foi enviado. */
function isTemplateError(err: unknown): err is WhatsAppApiError {
  return err instanceof WhatsAppApiError && err.code !== null && err.code >= 132000 && err.code < 133000;
}

/**
 * Envia um modelo e grava na conversa. Com `preferred` (modelo em blocos), tenta ele primeiro e só
 * usa `template` se a Meta disser que o preferido não está disponível.
 */
export async function sendTemplateAndRecord(
  deps: Pick<ConversationDeps, 'db' | 'services'>,
  contactId: number,
  template: string,
  params: string[],
  opts: { title?: string; quickReplies?: string[]; preferred?: TemplateMessage | null } = {},
): Promise<boolean> {
  const { title = 'Aviso da semana', quickReplies = [], preferred = null } = opts;
  const contact = get<{ phone: string }>(deps.db, 'SELECT phone FROM wa_contacts WHERE id = ?', contactId)!;
  let waId: string | null = null;
  let status: 'enviada' | 'falhou' = 'enviada';
  let used: TemplateMessage = { name: template, params, text: `Oi, ${params[0]}! ${title}: ${params[1]}` };
  try {
    let sent = null;
    if (preferred) {
      try {
        sent = await deps.services.whatsapp.sendTemplate(contact.phone, preferred.name, preferred.params);
        used = preferred;
      } catch (err) {
        if (!isTemplateError(err)) throw err;
        console.warn(`[aviso] modelo "${preferred.name}" indisponível na Meta (${err.code}); usando "${template}"`);
      }
    }
    sent ??= await deps.services.whatsapp.sendTemplate(contact.phone, template, params, undefined, quickReplies);
    waId = sent.id;
  } catch (err) {
    console.error(`[aviso] falha ao enviar o modelo para o contato #${contactId}:`, err);
    status = 'falhou';
  }
  run(
    deps.db,
    `INSERT INTO wa_messages (contact_id, wa_message_id, direction, author, type, body, payload, status, created_at)
     VALUES (?, ?, 'out', 'ia', 'template', ?, ?, ?, ?)`,
    contactId, waId, used.text, used.name, status, nowISO(),
  );
  return status === 'enviada';
}
