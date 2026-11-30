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

/**
 * Ativação: marca início e o 1º ciclo pago (1 mês no mensal, 12 no anual). Reativação de quem estava
 * vencido (cancelado que paga de novo): o novo ciclo conta de hoje e soma em `months_paid`.
 * Se o vencimento ainda não passou, nada novo foi pago: o vencimento e `months_paid` ficam como estão.
 */
export function activateCustomer(db: DB, id: number, startDateInput?: string) {
  const current = get<CycleRow & { monthsPaid: number }>(
    db,
    'SELECT cycle, start_date AS startDate, renewal_date AS renewalDate, months_paid AS monthsPaid FROM customers WHERE id = ?',
    id,
  );
  if (!current) throw new Error(`cliente #${id} não encontrado`);
  const startDate = current.startDate ?? startDateInput ?? todayISO();
  const today = todayISO();
  const expired = !!current.renewalDate && current.renewalDate < today;
  const renewalDate = expired
    ? addDays(today, CYCLE_DAYS[current.cycle])
    : (current.renewalDate ?? addDays(startDate, CYCLE_DAYS[current.cycle]));
  const monthsPaid = expired
    ? current.monthsPaid + CYCLE_MONTHS[current.cycle]
    : Math.max(current.monthsPaid, CYCLE_MONTHS[current.cycle]);
  run(
    db,
    `UPDATE customers SET status = 'ativo', start_date = ?, renewal_date = ?, months_paid = ?,
            cancel_reason = NULL, cancelled_at = NULL, updated_at = ? WHERE id = ?`,
    startDate,
    renewalDate,
    monthsPaid,
    nowISO(),
    id,
  );
}

/** Registra o pagamento de mais um ciclo — mês ou ano. Em dia, soma ao vencimento; com atraso, conta de hoje. */
export function renewCustomer(db: DB, id: number) {
  const current = get<CycleRow>(db, 'SELECT cycle, renewal_date AS renewalDate FROM customers WHERE id = ?', id);
  if (!current) throw new Error(`cliente #${id} não encontrado`);
  const today = todayISO();
  const base = current.renewalDate && current.renewalDate > today ? current.renewalDate : today;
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
