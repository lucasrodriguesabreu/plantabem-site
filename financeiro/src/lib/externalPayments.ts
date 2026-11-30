import type { DB } from '../db.ts';
import { CYCLES, PLANS, PLAN_TABLE, type Cycle, type PlanId } from '../plans.ts';
import type { MpPayment, MpPreapproval } from '../services/mercadopago.ts';
import { insertPayment } from './paymentsStore.ts';
import { getSubscriptionByMpId, insertSubscription, type SubscriptionRow } from './subscriptionsStore.ts';

/**
 * `customer_id` reservado para pagamentos/assinaturas que não vieram do nosso checkout — por
 * exemplo, uma assinatura configurada direto em "Planos de assinatura" no painel do Mercado Pago,
 * ou um pagamento avulso cobrado manualmente por lá. Não existe cliente nosso para vincular, então
 * a API principal nunca deve ser avisada para ativar/renovar um plano nestes casos (ver os pontos
 * que chamam `notifyIfApproved` em `webhook.ts` e `subscriptionCharges.ts`).
 */
export const EXTERNAL_CUSTOMER_ID = 0;

function isPlanId(v: unknown): v is PlanId {
  return typeof v === 'string' && (PLANS as readonly string[]).includes(v);
}

function isCycle(v: unknown): v is Cycle {
  return typeof v === 'string' && (CYCLES as readonly string[]).includes(v);
}

/** Deriva plano/ciclo a partir de um texto livre (`reason` da assinatura, `description` do
 *  pagamento) quando a origem foi externa ao site — ex.: "...plano Vaso (mensal)" -> vaso/mensal.
 *  Sem nenhuma pista no texto, assume vaso/mensal (o mais barato) para não superestimar o plano. */
function guessPlanAndCycle(text: string | null | undefined): { plan: PlanId; cycle: Cycle } {
  const t = (text ?? '').toLowerCase();
  const plan = PLANS.find((p) => t.includes(PLAN_TABLE[p].name.toLowerCase())) ?? 'vaso';
  const cycle = CYCLES.find((c) => t.includes(c)) ?? 'mensal';
  return { plan, cycle };
}

/** `external_reference` só é um customer_id de verdade quando a cobrança veio do nosso checkout
 *  (que sempre grava o id do cliente ali). Caso contrário, não há cliente nosso para vincular. */
function externalCustomerId(externalReference: unknown): number {
  const n = Number(externalReference);
  return Number.isInteger(n) && n > 0 ? n : EXTERNAL_CUSTOMER_ID;
}

/**
 * "Adota" uma assinatura (preapproval) que não foi criada pelo nosso checkout, criando o registro
 * local a partir do que o Mercado Pago sabe sobre ela. A partir daí, as cobranças dessa assinatura
 * deixam de ser ignoradas por "não bater com nenhuma assinatura nossa" e passam a cair em
 * `payments` normalmente, como qualquer outra.
 */
export async function adoptExternalSubscription(db: DB, preapproval: MpPreapproval): Promise<SubscriptionRow | undefined> {
  const { plan, cycle } = guessPlanAndCycle(preapproval.reason);
  const amountCents = Math.round((preapproval.auto_recurring?.transaction_amount ?? 0) * 100);
  await insertSubscription(db, preapproval, {
    customerId: externalCustomerId(preapproval.external_reference),
    whatsapp: null,
    plan,
    cycle,
    amountCents,
    payerEmail: preapproval.payer_email ?? '',
  });
  return getSubscriptionByMpId(db, String(preapproval.id));
}

/**
 * Grava um pagamento avulso que não veio do nosso checkout (ex.: cobrado direto no painel do
 * Mercado Pago, como num teste manual) — sem isso, ele ficava só na conta do Mercado Pago e nunca
 * aparecia no extrato daqui. Quando o pagamento tem os metadados que o nosso checkout sempre grava
 * (`plan`, `cycle`, `customer_id`, `whatsapp`), usa eles em vez de adivinhar — é sinal de que era um
 * pagamento nosso que, por algum motivo, não tinha sido salvo ainda quando o webhook chegou.
 */
export async function adoptExternalPayment(db: DB, mpPayment: MpPayment): Promise<void> {
  const meta = (mpPayment.metadata ?? {}) as Record<string, unknown>;
  const hasOwnMetadata = isPlanId(meta.plan) && isCycle(meta.cycle);
  const { plan, cycle } = hasOwnMetadata
    ? { plan: meta.plan as PlanId, cycle: meta.cycle as Cycle }
    : guessPlanAndCycle(mpPayment.description);
  const customerId = meta.customer_id != null ? externalCustomerId(meta.customer_id) : externalCustomerId(mpPayment.external_reference);
  const whatsapp = typeof meta.whatsapp === 'string' ? meta.whatsapp : null;

  await insertPayment(db, mpPayment, {
    customerId,
    whatsapp,
    plan,
    cycle,
    amountCents: Math.round(mpPayment.transaction_amount * 100),
  });
}
