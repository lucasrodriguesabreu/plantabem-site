import { all, get, run } from '../db.ts';
import { nowISO, todayISO } from '../lib/dates.ts';
import { weekCare, type WeekCare } from '../lib/week.ts';
import { WEEKDAYS, type Weekday } from '../types.ts';
import { findWaContactByPhone } from './assistantTools.ts';
import { sendAndRecord, type ConversationDeps } from './conversation.ts';
import { toWaNumber } from './whatsapp.ts';

/**
 * Aviso semanal: no dia da semana que o cliente escolheu (a partir das 9 h, horário de
 * São Paulo), manda o que fazer com cada planta. Dentro da janela de 24 h da Meta vai texto
 * completo; fora dela, só o modelo aprovado (`WHATSAPP_NOTICE_TEMPLATE`).
 * Chamado de hora em hora pelo cron (`POST /api/internal/notices/run`).
 */

const WINDOW_MS = 24 * 60 * 60 * 1000;
const START_HOUR = 9;
const SUMMARY_MAX = 900;
const TZ = 'America/Sao_Paulo';

const CARE_LABEL: Record<string, string> = { rega: 'regar', adubacao: 'adubar', revisao: 'revisar folhas e pragas' };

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

function dayLabel(item: WeekCare, today: string): string {
  if (item.atrasado) return 'atrasado';
  if (item.data === today) return 'hoje';
  const [, m, d] = item.data.split('-');
  return `${d}/${m}`;
}

/** Texto completo, para dentro da janela de 24 h. */
export function noticeText(firstName: string, items: WeekCare[], today: string): string {
  if (!items.length) {
    return `Oi, ${firstName}! 🌿 Esta semana não há cuidado marcado nas suas plantas. Que tal mandar uma foto nova de cada uma para eu acompanhar como estão?`;
  }
  const lines = items.map((i) => `• ${i.planta}: ${CARE_LABEL[i.cuidado] ?? i.cuidado} (${dayLabel(i, today)})`);
  return `Oi, ${firstName}! 🌿 O que fazer com as suas plantas nesta semana:\n\n${lines.join('\n')}\n\nQuando fizer, é só me contar. E se alguma estiver diferente, manda uma foto!`;
}

/** Uma linha só (a Meta não aceita quebra de linha em parâmetro de modelo), para fora da janela. */
export function noticeSummary(items: WeekCare[], today: string): string {
  if (!items.length) return 'nenhum cuidado marcado esta semana; mande uma foto nova das plantas para eu acompanhar';
  const text = items.map((i) => `${i.planta}: ${CARE_LABEL[i.cuidado] ?? i.cuidado} (${dayLabel(i, today)})`).join('; ');
  return (text.length > SUMMARY_MAX ? `${text.slice(0, SUMMARY_MAX - 1)}…` : text).replace(/\s+/g, ' ');
}

export async function runWeeklyNotices(deps: ConversationDeps, now: Date = new Date()): Promise<NoticeResult> {
  const { db, services, config } = deps;
  const result: NoticeResult = { sent: 0, skipped: 0, failed: 0 };
  const clock = saoPauloClock(now);
  if (clock.hour < START_HOUR) return result;
  const today = todayISO(now);

  const due = all<DueRow>(
    db,
    `SELECT cu.id AS customerId, cu.name, cu.whatsapp, cu.lgpd_consent_at AS consentAt, cu.last_notice_at AS lastNoticeAt,
            w.id AS contactId, w.phone, w.last_inbound_at AS lastInboundAt, w.paused_notices AS paused
       FROM customers cu LEFT JOIN wa_contacts w ON w.customer_id = cu.id
      WHERE cu.status = 'ativo' AND cu.notice_day = ?
      ORDER BY cu.id`,
    clock.weekday,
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

    const items = weekCare(db, row.customerId, today);
    const firstName = row.name.trim().split(/\s+/)[0] || 'tudo bem';
    let ok: boolean;
    if (windowOpen) {
      ok = (await sendAndRecord(deps, contactId, { text: noticeText(firstName, items, today) }, 'ia')).ok;
    } else {
      ok = await sendTemplateAndRecord(deps, contactId, config.noticeTemplate, [firstName, noticeSummary(items, today)]);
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

async function sendTemplateAndRecord(
  deps: Pick<ConversationDeps, 'db' | 'services'>,
  contactId: number,
  template: string,
  params: string[],
): Promise<boolean> {
  const contact = get<{ phone: string }>(deps.db, 'SELECT phone FROM wa_contacts WHERE id = ?', contactId)!;
  let waId: string | null = null;
  let status: 'enviada' | 'falhou' = 'enviada';
  try {
    waId = (await deps.services.whatsapp.sendTemplate(contact.phone, template, params)).id;
  } catch (err) {
    console.error(`[aviso] falha ao enviar o modelo para o contato #${contactId}:`, err);
    status = 'falhou';
  }
  run(
    deps.db,
    `INSERT INTO wa_messages (contact_id, wa_message_id, direction, author, type, body, payload, status, created_at)
     VALUES (?, ?, 'out', 'ia', 'template', ?, ?, ?, ?)`,
    contactId, waId, `Oi, ${params[0]}! Aviso da semana: ${params[1]}`, template, status, nowISO(),
  );
  return status === 'enviada';
}
