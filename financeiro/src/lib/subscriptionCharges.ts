import type { Config } from '../config.ts';
import type { DB } from '../db.ts';
import { MercadoPagoApiError, type MpAuthorizedPayment, type MercadoPagoClient } from '../services/mercadopago.ts';
import { adoptExternalSubscription, EXTERNAL_CUSTOMER_ID } from './externalPayments.ts';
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

  let sub = await getSubscriptionByMpId(db, preapprovalId);
  if (!sub) {
    // Assinatura que não criamos por aqui (ex.: configurada direto em "Planos de assinatura" no
    // painel do Mercado Pago). Adota agora, para que esta e as próximas cobranças não se percam.
    let preapproval;
    try {
      preapproval = await mp.getSubscription(preapprovalId);
    } catch (err) {
      if (err instanceof MercadoPagoApiError && err.status === 404) return 'ignorado'; // assinatura não existe (ex.: notificação de teste)
      throw err;
    }
    sub = await adoptExternalSubscription(db, preapproval);
    if (!sub) return 'ignorado';
  }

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
  // Assinatura externa, sem cliente nosso vinculado: não há quem ativar na API principal.
  if (mpPayment.status === 'approved' && sub.customerId !== EXTERNAL_CUSTOMER_ID) await notifyIfApproved(db, config, id);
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
