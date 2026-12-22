import { all, get, run } from '../db.ts';
import { findWaContactByPhone } from './assistantTools.ts';
import { todayISO } from '../lib/dates.ts';
import { dayLines, daySummary, loadWeekPlan, type PlanDay } from '../lib/weekPlan.ts';
import { sendAndRecord, type ConversationDeps } from './conversation.ts';
import { saoPauloClock, sendTemplateAndRecord } from './notices.ts';
import { dayTemplate } from './templates.ts';

/**
 * Lembrete do dia: quando a semana de um assinante tem algo a fazer hoje (ex.: "tirar do sol
 * forte"), manda uma mensagem às 10 h, duas horas antes de a tarde começar. Dia com
 * "nada a fazer" não gera mensagem. Uma vez por dia por cliente (`customers.last_day_alert_on`).
 * A rega fica de fora quando o lembrete de rega (`waterReminders.ts`) pode ser enviado.
 * Se o cron falhar às 10 h, as rodadas seguintes tentam de novo até as 18 h.
 * Dentro da janela de 24 h da Meta vai texto; fora dela, o modelo em blocos (`templates.ts`)
 * ou, enquanto ele não estiver aprovado, o de uma linha (`WHATSAPP_DAY_ALERT_TEMPLATE`; `off` desliga os dois).
 * Chamado de hora em hora, junto do aviso semanal (`POST /api/internal/notices/run`).
 */

const WINDOW_MS = 24 * 60 * 60 * 1000;
export const DAY_ALERT_HOUR = 10;
const LAST_HOUR = 18;

export interface DayAlertResult {
  sent: number;
  skipped: number;
  failed: number;
}

type Row = {
  customerId: number;
  name: string;
  whatsapp: string;
  contactId: number | null;
  lastInboundAt: string | null;
  paused: number | null;
  lastNoticeAt: string | null;
  lastAlertOn: string | null;
};

/** Texto do lembrete, com a dica de horário de cada tipo de cuidado. */
export function dayAlertText(firstName: string, day: PlanDay, plants: number): string {
  const hints: string[] = [];
  if (day.tasks.some((t) => t.care === 'sol')) hints.push('Faça antes de a tarde começar, que é quando o sol fica mais forte.');
  if (day.tasks.some((t) => t.care === 'frio')) hints.push('Faça antes de anoitecer.');
  return [
    `Oi, ${firstName}! 🌿 Lembrete de hoje:`,
    dayLines(day, plants <= 1),
    ...hints,
    'Quando fizer, é só me contar.',
  ].join('\n\n');
}

export async function runDayAlerts(deps: ConversationDeps, now: Date = new Date()): Promise<DayAlertResult> {
  const { db, services, config } = deps;
  const result: DayAlertResult = { sent: 0, skipped: 0, failed: 0 };
  const clock = saoPauloClock(now);
  if (clock.hour < DAY_ALERT_HOUR || clock.hour >= LAST_HOUR) return result;
  const today = todayISO(now);

  const rows = all<Row>(
    db,
    `SELECT cu.id AS customerId, cu.name, cu.whatsapp, w.id AS contactId, w.last_inbound_at AS lastInboundAt,
            w.paused_notices AS paused, cu.last_notice_at AS lastNoticeAt, cu.last_day_alert_on AS lastAlertOn
       FROM customers cu LEFT JOIN wa_contacts w ON w.customer_id = cu.id
      WHERE cu.status = 'ativo'
      ORDER BY cu.id, w.id`,
  );

  const seen = new Set<number>();
  for (const row of rows) {
    if (seen.has(row.customerId)) continue;
    seen.add(row.customerId);
    if (row.lastAlertOn === today) { result.skipped++; continue; }
    // O aviso semanal de hoje já trouxe o dia de hoje.
    if (row.lastNoticeAt && todayISO(new Date(row.lastNoticeAt)) === today) { result.skipped++; continue; }

    // Cadastro do site sem conversa ligada: liga a conversa que já existe com o número. Sem conversa
    // nenhuma, o lembrete não cria contato (o aviso de domingo e o de rega criam).
    let contactId = row.contactId;
    let lastInboundAt = row.lastInboundAt;
    let paused = row.paused;
    if (contactId === null) {
      const existing = findWaContactByPhone(db, row.whatsapp);
      if (!existing || (existing.customerId !== null && existing.customerId !== row.customerId)) { result.skipped++; continue; }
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
    if (paused) { result.skipped++; continue; }

    const windowOpen = lastInboundAt ? now.getTime() - Date.parse(lastInboundAt) < WINDOW_MS : false;
    if (!windowOpen && !config.dayAlertTemplate) { result.skipped++; continue; }

    const plan = await loadWeekPlan(db, services.weather, row.customerId, today);
    // A rega tem lembrete próprio, com botões (waterReminders.ts): aqui fica o resto do dia.
    const waterHandled = windowOpen || !!config.waterAlertTemplate;
    const planDay = plan.days[0];
    const day = planDay && waterHandled ? { ...planDay, tasks: planDay.tasks.filter((t) => t.care !== 'rega') } : planDay;
    if (!day || !day.tasks.length) {
      // Nada a fazer hoje: não manda nada (e não tenta de novo nas próximas horas).
      run(db, 'UPDATE customers SET last_day_alert_on = ? WHERE id = ?', today, row.customerId);
      result.skipped++;
      continue;
    }

    const firstName = row.name.trim().split(/\s+/)[0] || 'tudo bem';
    const ok = windowOpen
      ? (await sendAndRecord(deps, contactId, { text: dayAlertText(firstName, day, plan.plants.length) }, 'ia')).ok
      : await sendTemplateAndRecord(deps, contactId, config.dayAlertTemplate, [firstName, daySummary(day)], {
          title: 'Lembrete de hoje',
          preferred: dayTemplate(firstName, day),
        });
    if (ok) {
      run(db, 'UPDATE customers SET last_day_alert_on = ? WHERE id = ?', today, row.customerId);
      result.sent++;
    } else {
      result.failed++; // sem marcar: a próxima rodada tenta de novo
    }
  }
  if (result.sent || result.failed) console.info(`[lembrete do dia] enviados ${result.sent}, falhas ${result.failed}, pulados ${result.skipped}`);
  return result;
}
