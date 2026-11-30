import type { Config } from '../config.ts';
import type { DB } from '../db.ts';
import type { MpAuthorizedPayment, MercadoPagoClient } from '../services/mercadopago.ts';
import { notifyIfApproved } from './notify.ts';
import { getByMpId, insertPayment, updateStatusFromMp } from './paymentsStore.ts';
import { getSubscriptionByMpId, updateSubscriptionFromMp, type SubscriptionRow } from './subscriptionsStore.ts';

/**
 * Cobrança recorrente: a cada ciclo o Mercado Pago gera uma cobrança ("authorized payment") da
 * assinatura e tenta cobrar o cartão. Aqui ela vira uma linha normal em `payments` (com o
 * `subscription_id` e o WhatsApp da assinatura) e, se aprovada, renova o plano na API principal
 * pelo mesmo caminho do pagamento único (`notifyIfApproved`, idempotente).
 */
export async function processAuthorizedPayment(
  db: DB,
  config: Config,
  mp: MercadoPagoClient,
  authorized: MpAuthorizedPayment,
): Promise<'ignorado' | 'registrado'> {
  const preapprovalId = authorized.preapproval_id;
  const paymentId = authorized.payment?.id;
  // Cobrança ainda agendada, sem tentativa de pagamento: o Mercado Pago avisa de novo quando houver.
  if (!preapprovalId || paymentId === undefined || paymentId === null) return 'ignorado';

  const sub = await getSubscriptionByMpId(db, preapprovalId);
  if (!sub) return 'ignorado'; // assinatura que não criamos por aqui

  const mpPayment = await mp.getPayment(String(paymentId));
  const id = String(mpPayment.id);
  if (await getByMpId(db, id)) {
    await updateStatusFromMp(db, mpPayment);
  } else {
    try {
      await insertPayment(db, mpPayment, {
        customerId: sub.customerId,
        whatsapp: sub.whatsapp,
        plan: sub.plan,
        cycle: sub.cycle,
        amountCents: Math.round(mpPayment.transaction_amount * 100) || sub.amountCents,
        subscriptionId: sub.mpPreapprovalId,
      });
    } catch (err) {
      // Duas notificações do mesmo pagamento chegaram juntas: a outra já inseriu.
      if ((err as { code?: string }).code !== 'ER_DUP_ENTRY') throw err;
      await updateStatusFromMp(db, mpPayment);
    }
  }
  if (mpPayment.status === 'approved') await notifyIfApproved(db, config, id);
  return 'registrado';
}

/** Recupera uma assinatura: atualiza o status e processa todas as cobranças que o Mercado Pago já gerou. */
export async function syncSubscription(db: DB, config: Config, mp: MercadoPagoClient, sub: SubscriptionRow): Promise<number> {
  await updateSubscriptionFromMp(db, await mp.getSubscription(sub.mpPreapprovalId));
  let registered = 0;
  for (const authorized of await mp.searchAuthorizedPayments(sub.mpPreapprovalId)) {
    const withOwner = { ...authorized, preapproval_id: authorized.preapproval_id ?? sub.mpPreapprovalId };
    if ((await processAuthorizedPayment(db, config, mp, withOwner)) === 'registrado') registered++;
  }
  return registered;
}
