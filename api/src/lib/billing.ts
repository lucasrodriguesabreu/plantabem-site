import { type DB, get, run } from '../db.ts';
import { CYCLE_DAYS, CYCLE_MONTHS, type Cycle } from '../plans.ts';
import { addDays, nowISO, todayISO } from './dates.ts';

/**
 * Ativação e renovação de clientes — usadas tanto pela ação manual da equipe
 * (`PATCH /api/customers/:id/status`, `POST /api/customers/:id/renew`) quanto
 * pela confirmação automática de pagamento (`POST /api/internal/payments/confirm`,
 * chamada pelo app financeiro quando o Mercado Pago aprova um pagamento).
 */

interface CycleRow {
  cycle: Cycle;
  startDate: string | null;
  renewalDate: string | null;
}

/** 1ª ativação: marca início e o 1º ciclo pago (1 mês no mensal, 12 no anual). */
export function activateCustomer(db: DB, id: number, startDateInput?: string) {
  const current = get<CycleRow>(db, 'SELECT cycle, start_date AS startDate, renewal_date AS renewalDate FROM customers WHERE id = ?', id);
  if (!current) throw new Error(`cliente #${id} não encontrado`);
  const startDate = current.startDate ?? startDateInput ?? todayISO();
  const renewalDate = current.renewalDate ?? addDays(startDate, CYCLE_DAYS[current.cycle]);
  run(
    db,
    `UPDATE customers SET status = 'ativo', start_date = ?, renewal_date = ?, months_paid = MAX(months_paid, ?),
            cancel_reason = NULL, cancelled_at = NULL, updated_at = ? WHERE id = ?`,
    startDate,
    renewalDate,
    CYCLE_MONTHS[current.cycle],
    nowISO(),
    id,
  );
}

/** Registra o pagamento de mais um ciclo — mês ou ano. */
export function renewCustomer(db: DB, id: number) {
  const current = get<CycleRow>(db, 'SELECT cycle, renewal_date AS renewalDate FROM customers WHERE id = ?', id);
  if (!current) throw new Error(`cliente #${id} não encontrado`);
  const base = current.renewalDate ?? todayISO();
  run(
    db,
    'UPDATE customers SET months_paid = months_paid + ?, renewal_date = ?, updated_at = ? WHERE id = ?',
    CYCLE_MONTHS[current.cycle],
    addDays(base, CYCLE_DAYS[current.cycle]),
    nowISO(),
    id,
  );
}

/** Pagamento confirmado: ativa quem ainda não estava ativo, renova quem já estava. */
export function activateOrRenewCustomer(db: DB, id: number) {
  const current = get<{ status: string }>(db, 'SELECT status FROM customers WHERE id = ?', id);
  if (!current) throw new Error(`cliente #${id} não encontrado`);
  if (current.status === 'ativo') renewCustomer(db, id);
  else activateCustomer(db, id);
}
