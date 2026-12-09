import { get, run, transaction, type DB } from '../db.ts';
import type { WaButton } from '../services/whatsapp.ts';
import { addDays, nowISO, todayISO } from './dates.ts';

/** Botões do lembrete de rega; o id leva a rotina (`reminders.id`) a que o toque se refere. */
export const WATER_DONE_PREFIX = 'rega_feita_';
export const WATER_LATER_PREFIX = 'rega_depois_';
/** "Me lembra mais tarde": o lembrete volta depois deste tempo. */
export const WATER_SNOOZE_MS = 2 * 60 * 60 * 1000;

export const WATER_DONE_TITLE = 'Já reguei';
export const WATER_LATER_TITLE = 'Me lembra mais tarde';

export function waterButtons(reminderId: number): WaButton[] {
  return [
    { id: `${WATER_DONE_PREFIX}${reminderId}`, title: WATER_DONE_TITLE },
    { id: `${WATER_LATER_PREFIX}${reminderId}`, title: WATER_LATER_TITLE },
  ];
}

/** Lê o id do botão tocado; `null` quando não é de um lembrete de rega. */
export function parseWaterPayload(payload: string | null): { action: 'done' | 'later'; reminderId: number } | null {
  if (!payload) return null;
  for (const [prefix, action] of [[WATER_DONE_PREFIX, 'done'], [WATER_LATER_PREFIX, 'later']] as const) {
    if (!payload.startsWith(prefix)) continue;
    const rest = payload.slice(prefix.length);
    if (!/^\d{1,12}$/.test(rest)) return null;
    return { action, reminderId: Number(rest) };
  }
  return null;
}

const DONE_LABEL: Record<string, string> = { rega: 'Rega feita', adubacao: 'Adubação feita', revisao: 'Revisão feita' };

/**
 * Marca o cuidado como feito hoje: com rotina, a próxima data é hoje + frequência. Registra na ficha
 * da planta e zera o "lembrar mais tarde". Usado pela área do cliente e pelos botões do WhatsApp.
 */
export function completeReminder(
  db: DB,
  r: { id: number; plantId: number; type: string; nextDate: string; frequencyDays: number | null },
): void {
  const today = todayISO();
  const next = r.frequencyDays ? addDays(today, r.frequencyDays) : r.nextDate;
  transaction(db, () => {
    run(db, 'UPDATE reminders SET done_at = ?, next_date = ?, water_snooze_until = NULL WHERE id = ?', today, next, r.id);
    run(
      db,
      `INSERT INTO plant_records (plant_id, kind, title, source, created_at) VALUES (?, 'feito', ?, 'cliente', ?)`,
      r.plantId,
      DONE_LABEL[r.type] ?? 'Cuidado feito',
      nowISO(),
    );
  });
}

/** A rotina de rega de um cliente, ou `undefined` se o id não é dele (o id vem de um botão: nunca confiar). */
export function ownedWaterReminder(db: DB, customerId: number, reminderId: number) {
  return get<{ id: number; plantId: number; type: string; nextDate: string; frequencyDays: number | null; doneAt: string | null; nickname: string }>(
    db,
    `SELECT r.id, r.plant_id AS plantId, r.type, r.next_date AS nextDate, r.frequency_days AS frequencyDays,
            r.done_at AS doneAt, pl.nickname
       FROM reminders r JOIN plants pl ON pl.id = r.plant_id
      WHERE r.id = ? AND r.type = 'rega' AND pl.customer_id = ?`,
    reminderId,
    customerId,
  );
}
