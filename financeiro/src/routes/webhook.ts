import { Hono } from 'hono';
import type { Config } from '../config.ts';
import type { DB } from '../db.ts';
import { HttpError } from '../lib/errors.ts';
import { notifyIfApproved } from '../lib/notify.ts';
import { getByMpId, updateStatusFromMp } from '../lib/paymentsStore.ts';
import { MercadoPagoClient } from '../services/mercadopago.ts';

/**
 * Webhook do Mercado Pago. Nunca confiamos no corpo da notificação — ele só diz
 * "um pagamento mudou"; sempre buscamos o pagamento de novo na API deles com o
 * access token antes de agir. A assinatura (`x-signature`) prova que quem
 * chamou foi o Mercado Pago (segredo em `MP_WEBHOOK_SECRET`).
 */
export interface WebhookDeps {
  db: DB;
  config: Config;
  mp: MercadoPagoClient;
}

export function webhookRoutes({ db, config, mp }: WebhookDeps) {
  const app = new Hono();

  app.post('/api/webhooks/mercadopago', async (c) => {
    const dataId = c.req.query('data.id') ?? c.req.query('id') ?? '';
    const type = c.req.query('type') ?? c.req.query('topic') ?? '';
    // Lê o corpo (para o Mercado Pago não reenviar por timeout), mesmo sem usá-lo para decidir nada.
    await c.req.text().catch(() => '');

    if (!dataId || (type && type !== 'payment')) return c.json({ ok: true });

    if (!mp.verifySignature(c.req.header('x-signature'), c.req.header('x-request-id'), dataId)) {
      throw new HttpError(401, 'assinatura_invalida', 'Assinatura do webhook inválida.');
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
