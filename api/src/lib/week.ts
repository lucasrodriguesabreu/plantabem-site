import { all, type DB } from '../db.ts';
import { addDays } from './dates.ts';

export interface WeekCare {
  cuidado: string;
  data: string;
  planta_id: number;
  planta: string;
  atrasado: boolean;
}

/** Cuidados das plantas do cliente nos próximos 7 dias, incluindo os atrasados. */
export function weekCare(db: DB, customerId: number, today: string): WeekCare[] {
  return all<Omit<WeekCare, 'atrasado'>>(
    db,
    `SELECT r.type AS cuidado, r.next_date AS data, pl.id AS planta_id, pl.nickname AS planta
       FROM reminders r JOIN plants pl ON pl.id = r.plant_id
      WHERE pl.customer_id = ? AND r.next_date <= ?
        AND (r.frequency_days IS NOT NULL OR r.done_at IS NULL)
      ORDER BY r.next_date, r.id`,
    customerId,
    addDays(today, 7),
  ).map((r) => ({ ...r, atrasado: r.data < today }));
}
