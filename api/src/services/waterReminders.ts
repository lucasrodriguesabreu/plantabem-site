import { all, get, run } from '../db.ts';
import { nowISO, todayISO } from '../lib/dates.ts';
import { waterButtons } from '../lib/reminders.ts';
import { loadWeekPlan } from '../lib/weekPlan.ts';
import { findWaContactByPhone } from './assistantTools.ts';
import { sendAndRecord, type ConversationDeps } from './conversation.ts';
import { saoPauloClock, sendTemplateAndRecord } from './notices.ts';
import { toWaNumber } from './whatsapp.ts';

/**
 * Lembrete de rega: quando a semana de um assinante manda regar uma planta hoje (rotina vencida
 * ou vencendo hoje, já considerando chuva e calor), o cliente recebe "NOME, sua planta X precisa
 * ser regada hoje." com dois botões: "Já reguei" (anota a rega e agenda a próxima) e
 * "Me lembra mais tarde" (o lembrete volta 2 horas depois, de novo com os botões).
 *
 * O primeiro lembrete de cada rotina sai uma vez por dia, a partir das 10 h (se o cron falhar,
 * tenta até as 18 h); os "mais tarde" voltam até as 22 h. Um lembrete por planta. Dentro da janela
 * de 24 h da Meta vai texto com botões; fora dela, só o modelo `WHATSAPP_WATER_TEMPLATE`
 * (dois botões de resposta rápida). Chamado de hora em hora, junto do aviso semanal.
 * A resposta aos botões é tratada em `conversation.ts` (`answerWaterReply`).
 */

const WINDOW_MS = 24 * 60 * 60 * 1000;
export const WATER_FIRST_HOUR = 10;
const LAST_FIRST_HOUR = 18;
const LAST_HOUR = 22;

export interface WaterReminderResult {
  sent: number;
  skipped: number;
  failed: number;
}

type CustomerRow = {
  customerId: number;
  name: string;
  whatsapp: string;
  consentAt: string | null;
  contactId: number | null;
  lastInboundAt: string | null;
  paused: number | null;
};

type ReminderState = { id: number; alertOn: string | null; snoozeUntil: string | null };

export function waterAlertText(firstName: string, plant: string): string {
  return `${firstName}, sua planta *${plant}* precisa ser regada hoje. 💧\n\nAntes, toque a terra com o dedo: se ainda estiver úmida, espere mais um dia.`;
}

/** Parâmetro de modelo da Meta: sem quebra de linha. */
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

export async function runWaterReminders(deps: ConversationDeps, now: Date = new Date()): Promise<WaterReminderResult> {
  const { db, services, config } = deps;
  const result: WaterReminderResult = { sent: 0, skipped: 0, failed: 0 };
  const clock = saoPauloClock(now);
  if (clock.hour < WATER_FIRST_HOUR || clock.hour >= LAST_HOUR) return result;
  const today = todayISO(now);
  const nowMs = now.getTime();

  const rows = all<CustomerRow>(
    db,
    `SELECT cu.id AS customerId, cu.name, cu.whatsapp, cu.lgpd_consent_at AS consentAt,
            w.id AS contactId, w.last_inbound_at AS lastInboundAt, w.paused_notices AS paused
       FROM customers cu LEFT JOIN wa_contacts w ON w.customer_id = cu.id
      WHERE cu.status = 'ativo'
      ORDER BY cu.id, w.id`,
  );

  const seen = new Set<number>();
  for (const row of rows) {
    if (seen.has(row.customerId)) continue;
    seen.add(row.customerId);

    // Rotinas de rega que podem pedir lembrete hoje (a rega adiantada por causa do calor vence amanhã).
    const states = all<ReminderState>(
      db,
      `SELECT r.id, r.water_alert_on AS alertOn, r.water_snooze_until AS snoozeUntil
         FROM reminders r JOIN plants pl ON pl.id = r.plant_id
        WHERE pl.customer_id = ? AND r.type = 'rega' AND r.next_date <= date(?, '+1 day')
          AND (r.frequency_days IS NOT NULL OR r.done_at IS NULL)`,
      row.customerId,
      today,
    ).filter((s) => {
      if (s.alertOn !== today) return clock.hour < LAST_FIRST_HOUR;
      return s.snoozeUntil !== null && Date.parse(s.snoozeUntil) <= nowMs;
    });
    if (!states.length) continue;

    // Cadastro do site ainda sem conversa ligada: liga a que já existe com o número ou, havendo modelo, cria.
    let contactId = row.contactId;
    let lastInboundAt = row.lastInboundAt;
    let paused = row.paused;
    if (contactId === null) {
      const existing = findWaContactByPhone(db, row.whatsapp);
      if (existing) {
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

    const windowOpen = lastInboundAt ? nowMs - Date.parse(lastInboundAt) < WINDOW_MS : false;
    if (!windowOpen && !config.waterAlertTemplate) { result.skipped++; continue; }

    const plan = await loadWeekPlan(db, services.weather, row.customerId, today);
    const due = (plan.days[0]?.tasks ?? []).filter((t) => t.care === 'rega' && t.reminderId !== null && states.some((s) => s.id === t.reminderId));
    if (!due.length) { result.skipped++; continue; }

    if (contactId === null) {
      contactId = Number(
        run(
          db,
          `INSERT INTO wa_contacts (phone, profile_name, customer_id, stage, consent_at, created_at) VALUES (?, ?, ?, 'cliente', ?, ?)`,
          toWaNumber(row.whatsapp), row.name, row.customerId, row.consentAt, nowISO(),
        ).lastInsertRowid,
      );
    }

    const firstName = row.name.trim().split(/\s+/)[0] || 'tudo bem';
    for (const task of due) {
      const buttons = waterButtons(task.reminderId!);
      const ok = windowOpen
        ? (await sendAndRecord(deps, contactId, { text: waterAlertText(firstName, task.plant), buttons }, 'ia')).ok
        : await sendTemplateAndRecord(
            deps,
            contactId,
            config.waterAlertTemplate,
            [oneLine(firstName), oneLine(task.plant)],
            { title: 'Lembrete de rega', quickReplies: buttons.map((b) => b.id) },
          );
      if (ok) {
        run(db, 'UPDATE reminders SET water_alert_on = ?, water_snooze_until = NULL WHERE id = ?', today, task.reminderId);
        result.sent++;
      } else {
        result.failed++; // sem marcar: a próxima rodada tenta de novo
      }
    }
  }
  if (result.sent || result.failed) console.info(`[lembrete de rega] enviados ${result.sent}, falhas ${result.failed}, pulados ${result.skipped}`);
  return result;
}
