import { Hono } from 'hono';
import type { Config } from '../config.ts';
import type { DB } from '../db.ts';
import { HttpError } from '../lib/errors.ts';
import { notifyIfApproved } from '../lib/notify.ts';
import { getByMpId, updateStatusFromMp } from '../lib/paymentsStore.ts';
import { processAuthorizedPayment } from '../lib/subscriptionCharges.ts';
import { updateSubscriptionFromMp } from '../lib/subscriptionsStore.ts';
import { MercadoPagoApiError, MercadoPagoClient } from '../services/mercadopago.ts';

/**
 * Webhook do Mercado Pago. Nunca confiamos no corpo da notificação — ele só diz
 * "um pagamento mudou"; sempre buscamos o pagamento de novo na API deles com o
 * access token antes de agir. A assinatura (`x-signature`) prova que quem
 * chamou foi o Mercado Pago (segredo em `MP_WEBHOOK_SECRET`).
 *
 * Tópicos tratados: `payment` (pagamento único ou cobrança já registrada), e os da cobrança
 * recorrente — `subscription_preapproval` (assinatura criada, pausada ou cancelada) e
 * `subscription_authorized_payment` (a cobrança de um ciclo).
 */
const TOPICS = new Set(['payment', 'subscription_preapproval', 'subscription_authorized_payment']);

export interface WebhookDeps {
  db: DB;
  config: Config;
  mp: MercadoPagoClient;
}

/** 404 = id que não existe (ex.: notificação de teste do painel): não adianta reenviar. Outros erros: o MP tenta de novo. */
function mpFetchFailed(err: unknown, what: string): { ok: true } {
  console.error(`[webhook] falha ao buscar ${what} no Mercado Pago:`, err);
  if (err instanceof MercadoPagoApiError && err.status === 404) return { ok: true };
  throw new HttpError(502, 'mercadopago_falhou', 'Não foi possível consultar o Mercado Pago agora.');
}

export function webhookRoutes({ db, config, mp }: WebhookDeps) {
  const app = new Hono();

  app.post('/api/webhooks/mercadopago', async (c) => {
    const dataId = c.req.query('data.id') ?? c.req.query('id') ?? '';
    const type = c.req.query('type') ?? c.req.query('topic') ?? '';
    // Lê o corpo (para o Mercado Pago não reenviar por timeout), mesmo sem usá-lo para decidir nada.
    await c.req.text().catch(() => '');

    if (!dataId || (type && !TOPICS.has(type))) return c.json({ ok: true });

    if (!mp.verifySignature(c.req.header('x-signature'), c.req.header('x-request-id'), dataId)) {
      throw new HttpError(401, 'assinatura_invalida', 'Assinatura do webhook inválida.');
    }

    if (type === 'subscription_preapproval') {
      try {
        await updateSubscriptionFromMp(db, await mp.getSubscription(dataId));
      } catch (err) {
        return c.json(mpFetchFailed(err, `a assinatura ${dataId}`));
      }
      return c.json({ ok: true });
    }

    if (type === 'subscription_authorized_payment') {
      try {
        await processAuthorizedPayment(db, config, mp, await mp.getAuthorizedPayment(dataId));
      } catch (err) {
        if (!(err instanceof MercadoPagoApiError)) throw err;
        return c.json(mpFetchFailed(err, `a cobrança ${dataId}`));
      }
      return c.json({ ok: true });
    }

    let mpPayment;
    try {
      mpPayment = await mp.getPayment(dataId);
    } catch (err) {
      console.error(`[webhook] falha ao buscar o pagamento ${dataId} no Mercado Pago:`, err);
      // 200: evita que o Mercado Pago fique reenviando um id que nunca vamos achar.
      return c.json({ ok: true });
    }

    const local = await getByMpId(db, String(mpPayment.id));
    if (!local) {
      // Pagamento que não criamos por aqui (ex.: teste manual no painel do Mercado Pago). Ignora.
      console.info(`[webhook] pagamento ${mpPayment.id} desconhecido, ignorado.`);
      return c.json({ ok: true });
    }

    await updateStatusFromMp(db, mpPayment);
    if (mpPayment.status === 'approved') await notifyIfApproved(db, config, String(mpPayment.id));
    return c.json({ ok: true });
  });

  return app;
}
