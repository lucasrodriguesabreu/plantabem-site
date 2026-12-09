import { all, run } from '../db.ts';
import { todayISO } from '../lib/dates.ts';
import { dayLine, daySummary, loadWeekPlan, type PlanDay } from '../lib/weekPlan.ts';
import { sendAndRecord, type ConversationDeps } from './conversation.ts';
import { saoPauloClock, sendTemplateAndRecord } from './notices.ts';

/**
 * Lembrete do dia: quando a semana de um assinante tem algo a fazer hoje (ex.: "tirar do sol
 * forte"), manda uma mensagem às 10 h, duas horas antes de a tarde começar. Dia com
 * "nada a fazer" não gera mensagem. Uma vez por dia por cliente (`customers.last_day_alert_on`).
 * A rega fica de fora quando o lembrete de rega (`waterReminders.ts`) pode ser enviado.
 * Se o cron falhar às 10 h, as rodadas seguintes tentam de novo até as 18 h.
 * Dentro da janela de 24 h da Meta vai texto; fora dela, só o modelo `WHATSAPP_DAY_ALERT_TEMPLATE`.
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
  contactId: number;
  lastInboundAt: string | null;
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
    dayLine(day, plants <= 1),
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
    `SELECT cu.id AS customerId, cu.name, w.id AS contactId, w.last_inbound_at AS lastInboundAt,
            cu.last_notice_at AS lastNoticeAt, cu.last_day_alert_on AS lastAlertOn
       FROM customers cu JOIN wa_contacts w ON w.customer_id = cu.id
      WHERE cu.status = 'ativo' AND w.paused_notices = 0
      ORDER BY cu.id, w.id`,
  );

  const seen = new Set<number>();
  for (const row of rows) {
    if (seen.has(row.customerId)) continue;
    seen.add(row.customerId);
    if (row.lastAlertOn === today) { result.skipped++; continue; }
    // O aviso semanal de hoje já trouxe o dia de hoje.
    if (row.lastNoticeAt && todayISO(new Date(row.lastNoticeAt)) === today) { result.skipped++; continue; }

    const windowOpen = row.lastInboundAt ? now.getTime() - Date.parse(row.lastInboundAt) < WINDOW_MS : false;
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
      ? (await sendAndRecord(deps, row.contactId, { text: dayAlertText(firstName, day, plan.plants.length) }, 'ia')).ok
      : await sendTemplateAndRecord(deps, row.contactId, config.dayAlertTemplate, [firstName, daySummary(day)], 'Lembrete de hoje');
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
