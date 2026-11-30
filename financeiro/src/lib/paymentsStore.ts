import { all, get, run, type DB } from '../db.ts';
import type { Cycle, PlanId } from '../plans.ts';
import { nowISO } from './dates.ts';
import type { MpPayment } from '../services/mercadopago.ts';

export interface PaymentRow {
  id: number;
  customerId: number;
  /** WhatsApp do cliente (só dígitos). Vazio em pagamentos antigos ou criados sem o dado. */
  whatsapp: string | null;
  mpPaymentId: string;
  status: string;
  statusDetail: string | null;
  paymentMethodId: string | null;
  paymentTypeId: string | null;
  amountCents: number;
  installments: number | null;
  plan: PlanId;
  cycle: Cycle;
  payerEmail: string | null;
  dateCreated: string | null;
  dateApproved: string | null;
  /** Até quando o plano vale depois deste pagamento (AAAA-MM-DD); só preenchido após a API confirmar. */
  planExpiresAt: string | null;
  /** Assinatura recorrente de origem (`subscriptions.mp_preapproval_id`); null = pagamento único. */
  subscriptionId: string | null;
  notifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const PAYMENT_COLS = `
  id, customer_id AS customerId, whatsapp, mp_payment_id AS mpPaymentId, status, status_detail AS statusDetail,
  payment_method_id AS paymentMethodId, payment_type_id AS paymentTypeId, amount_cents AS amountCents,
  installments, plan, cycle, payer_email AS payerEmail, date_created AS dateCreated, date_approved AS dateApproved,
  plan_expires_at AS planExpiresAt, subscription_id AS subscriptionId, notified_at AS notifiedAt, created_at AS createdAt, updated_at AS updatedAt`;

/** payment_type_id que não reconhecemos (ex.: novos métodos do MP) viram "outro" — a coluna tem CHECK. */
const KNOWN_TYPES = new Set(['credit_card', 'debit_card', 'bank_transfer', 'pix', 'ticket']);
function normalizeType(t: string | undefined): string | null {
  if (!t) return null;
  return KNOWN_TYPES.has(t) ? t : 'outro';
}

/** Grava o pagamento recém-criado (resposta imediata da API do Mercado Pago). */
export async function insertPayment(
  db: DB,
  mp: MpPayment,
  extra: {
    customerId: number;
    plan: PlanId;
    cycle: Cycle;
    amountCents: number;
    whatsapp?: string | null;
    subscriptionId?: string | null;
  },
): Promise<void> {
  const now = nowISO();
  await run(
    db,
    `INSERT INTO payments (customer_id, whatsapp, subscription_id, mp_payment_id, status, status_detail,
                           payment_method_id, payment_type_id, amount_cents, installments, plan, cycle, payer_email,
                           date_created, date_approved, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    extra.customerId,
    extra.whatsapp ?? null,
    extra.subscriptionId ?? null,
    String(mp.id),
    mp.status,
    mp.status_detail ?? null,
    mp.payment_method_id ?? null,
    normalizeType(mp.payment_type_id),
    extra.amountCents,
    mp.installments ?? null,
    extra.plan,
    extra.cycle,
    mp.payer?.email ?? null,
    mp.date_created ?? now,
    mp.date_approved ?? null,
    now,
    now,
  );
}

/** Atualiza o status a partir de uma consulta nova à API do Mercado Pago (webhook ou sincronização). */
export async function updateStatusFromMp(db: DB, mp: MpPayment): Promise<PaymentRow | undefined> {
  await run(
    db,
    `UPDATE payments SET status = ?, status_detail = ?, payment_method_id = ?, payment_type_id = ?,
            installments = ?, payer_email = COALESCE(?, payer_email), date_approved = ?, updated_at = ?
     WHERE mp_payment_id = ?`,
    mp.status,
    mp.status_detail ?? null,
    mp.payment_method_id ?? null,
    normalizeType(mp.payment_type_id),
    mp.installments ?? null,
    mp.payer?.email ?? null,
    mp.date_approved ?? null,
    nowISO(),
    String(mp.id),
  );
  return getByMpId(db, String(mp.id));
}

export function getByMpId(db: DB, mpPaymentId: string): Promise<PaymentRow | undefined> {
  return get<PaymentRow>(db, `SELECT ${PAYMENT_COLS} FROM payments WHERE mp_payment_id = ?`, mpPaymentId);
}

/**
 * Reivindica o aviso à API principal de forma atômica: só um dos dois (webhook
 * em disparo duplicado, ou a confirmação síncrona do cartão) consegue `changes > 0`.
 */
export async function claimNotify(db: DB, mpPaymentId: string): Promise<boolean> {
  const res = await run(
    db,
    `UPDATE payments SET notified_at = ? WHERE mp_payment_id = ? AND status = 'approved' AND notified_at IS NULL`,
    nowISO(),
    mpPaymentId,
  );
  return res.changes > 0;
}

/** Chamada à API principal falhou: libera para uma próxima tentativa (reenvio do webhook ou sincronização). */
export async function releaseNotify(db: DB, mpPaymentId: string): Promise<void> {
  await run(db, `UPDATE payments SET notified_at = NULL WHERE mp_payment_id = ?`, mpPaymentId);
}

/**
 * Depois que a API principal confirma o pagamento, guarda o que ela devolveu: até quando o
 * plano vale (`renewalDate`) e o WhatsApp do cliente. O WhatsApp só entra se a linha ainda não tinha.
 */
export async function recordConfirmation(
  db: DB,
  mpPaymentId: string,
  info: { planExpiresAt: string | null; whatsapp: string | null },
): Promise<void> {
  await run(
    db,
    `UPDATE payments SET plan_expires_at = COALESCE(?, plan_expires_at), whatsapp = COALESCE(whatsapp, ?), updated_at = ?
     WHERE mp_payment_id = ?`,
    info.planExpiresAt,
    info.whatsapp,
    nowISO(),
    mpPaymentId,
  );
}

export interface ListFilters {
  status?: string;
  q?: string;
  from?: string;
  to?: string;
  limit: number;
  offset: number;
}

export async function listPayments(db: DB, f: ListFilters): Promise<{ items: PaymentRow[]; total: number }> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (f.status) {
    where.push('status = ?');
    params.push(f.status);
  }
  if (f.q) {
    const digits = f.q.replace(/\D/g, '');
    where.push(`(CAST(customer_id AS CHAR) = ? OR payer_email LIKE ? ESCAPE '\\\\' OR mp_payment_id = ? OR whatsapp LIKE ?)`);
    params.push(digits || '-1', `%${f.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`, f.q, digits.length >= 4 ? `%${digits}%` : '-1');
  }
  if (f.from) {
    where.push('date_created >= ?');
    params.push(f.from);
  }
  if (f.to) {
    where.push('date_created <= ?');
    params.push(f.to);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (await get<{ n: number }>(db, `SELECT COUNT(*) AS n FROM payments ${whereSql}`, ...params))!.n;
  const items = await all<PaymentRow>(
    db,
    `SELECT ${PAYMENT_COLS} FROM payments ${whereSql} ORDER BY date_created DESC, id DESC LIMIT ? OFFSET ?`,
    ...params,
    f.limit,
    f.offset,
  );
  return { items, total };
}

