import { all, get, run, type DB } from '../db.ts';
import type { Cycle, PlanId } from '../plans.ts';
import type { MpPreapproval } from '../services/mercadopago.ts';
import { nowISO } from './dates.ts';

/** Assinatura recorrente no cartão (uma por `preapproval` do Mercado Pago). */
export interface SubscriptionRow {
  id: number;
  customerId: number;
  whatsapp: string | null;
  mpPreapprovalId: string;
  /** `pending`, `authorized`, `paused` ou `cancelled` (igual ao Mercado Pago). */
  status: string;
  plan: PlanId;
  cycle: Cycle;
  amountCents: number;
  payerEmail: string | null;
  /** Próxima cobrança agendada pelo Mercado Pago. */
  nextPaymentDate: string | null;
  /** Até quando o plano vale depois da última cobrança confirmada na API (AAAA-MM-DD). */
  planExpiresAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const SUB_COLS = `
  id, customer_id AS customerId, whatsapp, mp_preapproval_id AS mpPreapprovalId, status, plan, cycle,
  amount_cents AS amountCents, payer_email AS payerEmail, next_payment_date AS nextPaymentDate,
  plan_expires_at AS planExpiresAt, cancelled_at AS cancelledAt, created_at AS createdAt, updated_at AS updatedAt`;

/** Assinaturas que ainda podem cobrar. */
const OPEN_STATUSES = ['pending', 'authorized', 'paused'];

export async function insertSubscription(
  db: DB,
  mp: MpPreapproval,
  extra: { customerId: number; whatsapp: string | null; plan: PlanId; cycle: Cycle; amountCents: number; payerEmail: string },
): Promise<void> {
  const now = nowISO();
  await run(
    db,
    `INSERT INTO subscriptions (customer_id, whatsapp, mp_preapproval_id, status, plan, cycle, amount_cents,
                                payer_email, next_payment_date, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    extra.customerId,
    extra.whatsapp,
    String(mp.id),
    mp.status,
    extra.plan,
    extra.cycle,
    extra.amountCents,
    extra.payerEmail,
    mp.next_payment_date ?? null,
    now,
    now,
  );
}

export function getSubscriptionByMpId(db: DB, mpPreapprovalId: string): Promise<SubscriptionRow | undefined> {
  return get<SubscriptionRow>(db, `SELECT ${SUB_COLS} FROM subscriptions WHERE mp_preapproval_id = ?`, mpPreapprovalId);
}

/** Assinatura ainda em vigor do cliente (impede criar uma segunda e cobrar em dobro). */
export function getOpenSubscriptionForCustomer(db: DB, customerId: number): Promise<SubscriptionRow | undefined> {
  return get<SubscriptionRow>(
    db,
    `SELECT ${SUB_COLS} FROM subscriptions WHERE customer_id = ? AND status IN (${OPEN_STATUSES.map(() => '?').join(', ')})
     ORDER BY id DESC LIMIT 1`,
    customerId,
    ...OPEN_STATUSES,
  );
}

export function listOpenSubscriptions(db: DB): Promise<SubscriptionRow[]> {
  return all<SubscriptionRow>(
    db,
    `SELECT ${SUB_COLS} FROM subscriptions WHERE status IN (${OPEN_STATUSES.map(() => '?').join(', ')}) ORDER BY id`,
    ...OPEN_STATUSES,
  );
}

export function listOpenSubscriptionsForCustomer(db: DB, customerId: number): Promise<SubscriptionRow[]> {
  return all<SubscriptionRow>(
    db,
    `SELECT ${SUB_COLS} FROM subscriptions WHERE customer_id = ? AND status IN (${OPEN_STATUSES.map(() => '?').join(', ')}) ORDER BY id`,
    customerId,
    ...OPEN_STATUSES,
  );
}

/** Atualiza status e próxima cobrança a partir de uma consulta nova ao Mercado Pago. */
export async function updateSubscriptionFromMp(db: DB, mp: MpPreapproval): Promise<SubscriptionRow | undefined> {
  const now = nowISO();
  await run(
    db,
    `UPDATE subscriptions SET status = ?, next_payment_date = ?, cancelled_at = IF(? = 'cancelled', COALESCE(cancelled_at, ?), cancelled_at),
            updated_at = ?
     WHERE mp_preapproval_id = ?`,
    mp.status,
    mp.next_payment_date ?? null,
    mp.status,
    now,
    now,
    String(mp.id),
  );
  return getSubscriptionByMpId(db, String(mp.id));
}

export async function setSubscriptionExpiry(db: DB, mpPreapprovalId: string, planExpiresAt: string | null): Promise<void> {
  if (!planExpiresAt) return;
  await run(
    db,
    'UPDATE subscriptions SET plan_expires_at = ?, updated_at = ? WHERE mp_preapproval_id = ?',
    planExpiresAt,
    nowISO(),
    mpPreapprovalId,
  );
}
