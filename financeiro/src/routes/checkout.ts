import { Hono } from 'hono';
import { z } from 'zod';
import type { Config } from '../config.ts';
import type { DB } from '../db.ts';
import { HttpError, parseJson } from '../lib/errors.ts';
import { notifyIfApproved } from '../lib/notify.ts';
import { getByMpId, insertPayment, updateStatusFromMp } from '../lib/paymentsStore.ts';
import { getOpenSubscriptionForCustomer, insertSubscription } from '../lib/subscriptionsStore.ts';
import { readCheckoutTicket, type CheckoutTicket } from '../lib/ticket.ts';
import { PLAN_TABLE, planPrice } from '../plans.ts';
import { renderCheckoutError, renderCheckoutPage } from '../pages/checkoutPage.ts';
import { MercadoPagoApiError, MercadoPagoClient } from '../services/mercadopago.ts';

export interface CheckoutDeps {
  db: DB;
  config: Config;
  mp: MercadoPagoClient;
}

const cpfRegex = /^\d{11}$/;
const emailField = z
  .string()
  .trim()
  .max(200)
  .refine((v) => z.email().safeParse(v).success, 'E-mail inválido.');
const cpfField = z
  .string()
  .trim()
  .transform((v) => v.replace(/\D/g, ''))
  .refine((v) => cpfRegex.test(v), 'Informe os 11 números do CPF.');

const pixInput = z.object({
  ticket: z.string().min(10).max(4096),
  email: emailField,
  cpf: cpfField,
});

const cardInput = z.object({
  ticket: z.string().min(10).max(4096),
  token: z.string().trim().min(10).max(4000),
  installments: z.coerce.number().int().min(1).max(12),
  paymentMethodId: z.string().trim().min(1).max(40),
  issuerId: z.union([z.string(), z.number()]).optional(),
  email: emailField,
  cpf: cpfField.optional(),
});

/** Cartão com cobrança recorrente: o mesmo token do Payment Brick, mas vira assinatura em vez de pagamento único. */
const subscriptionInput = z.object({
  ticket: z.string().min(10).max(4096),
  token: z.string().trim().min(10).max(4000),
  email: emailField,
});


/** Mensagens amigáveis para os motivos de recusa mais comuns (o resto cai num texto genérico). */
const REJECTION_LABEL: Record<string, string> = {
  cc_rejected_insufficient_amount: 'Saldo insuficiente no cartão.',
  cc_rejected_bad_filled_security_code: 'Confira o código de segurança (CVV) do cartão.',
  cc_rejected_bad_filled_date: 'Confira a validade do cartão.',
  cc_rejected_bad_filled_card_number: 'Confira o número do cartão.',
  cc_rejected_bad_filled_other: 'Confira os dados do cartão.',
  cc_rejected_call_for_authorize: 'O banco pediu para autorizar o pagamento antes. Fale com o banco ou use o Pix.',
  cc_rejected_card_disabled: 'Cartão desabilitado. Fale com o banco ou tente outro cartão.',
  cc_rejected_duplicated_payment: 'Já existe um pagamento igual em andamento.',
  cc_rejected_high_risk: 'O pagamento não foi aprovado por segurança. Tente outro cartão ou use o Pix.',
  cc_rejected_max_attempts: 'Muitas tentativas com este cartão. Tente outro cartão ou use o Pix.',
  cc_rejected_other_reason: 'O cartão recusou o pagamento. Tente outro cartão ou use o Pix.',
};

function readTicket(config: Config, ticket: string): CheckoutTicket {
  const parsed = readCheckoutTicket(config.checkoutLinkSecret, ticket);
  if (!parsed) throw new HttpError(400, 'link_invalido', 'Link de pagamento inválido ou expirado. Volte ao site e cadastre-se de novo.');
  return parsed;
}

export function checkoutRoutes({ db, config, mp }: CheckoutDeps) {
  const app = new Hono();

  app.get('/checkout', (c) => {
    const t = c.req.query('t') ?? '';
    const parsed = readCheckoutTicket(config.checkoutLinkSecret, t);
    if (!parsed) return c.html(renderCheckoutError(), 400);
    const amountCents = planPrice(parsed.plan, parsed.cycle);
    return c.html(
      renderCheckoutPage({
        ticket: t,
        plan: PLAN_TABLE[parsed.plan],
        cycle: parsed.cycle,
        amountCents,
        name: parsed.name,
        email: parsed.email,
        publicKey: config.mercadoPago.publicKey,
        siteUrl: config.siteUrl,
      }),
    );
  });

  app.post('/api/checkout/pix', async (c) => {
    if (!config.mercadoPago.accessToken) throw new HttpError(503, 'pagamento_nao_configurado', 'Pagamento ainda não está configurado.');
    const input = await parseJson(c, pixInput);
    const ticket = readTicket(config, input.ticket);
    const amountCents = planPrice(ticket.plan, ticket.cycle);
    const plan = PLAN_TABLE[ticket.plan];

    let mpPayment;
    try {
      mpPayment = await mp.createPixPayment({
        transactionAmount: amountCents / 100,
        description: `Assinatura Plantabem — plano ${plan.name} (${ticket.cycle})`,
        payer: { email: input.email, identification: { type: 'CPF', number: input.cpf } },
        externalReference: String(ticket.customerId),
        metadata: { plan: ticket.plan, cycle: ticket.cycle, customer_id: ticket.customerId, whatsapp: ticket.whatsapp },
        notificationUrl: config.selfUrl ? `${config.selfUrl}/api/webhooks/mercadopago` : undefined,
      });
    } catch (err) {
      console.error('[pix] falha ao criar pagamento:', err);
      throw new HttpError(502, 'mercadopago_falhou', 'Não foi possível gerar o Pix agora. Tente de novo em instantes.');
    }

    await insertPayment(db, mpPayment, {
      customerId: ticket.customerId,
      whatsapp: ticket.whatsapp,
      plan: ticket.plan,
      cycle: ticket.cycle,
      amountCents,
    });
    const qr = mpPayment.point_of_interaction?.transaction_data;
    if (!qr?.qr_code_base64 || !qr.qr_code) {
      throw new HttpError(502, 'mercadopago_falhou', 'O Mercado Pago não devolveu o QR code. Tente de novo.');
    }
    return c.json({ paymentId: String(mpPayment.id), status: mpPayment.status, qrCodeBase64: qr.qr_code_base64, qrCode: qr.qr_code });
  });

  app.post('/api/checkout/card', async (c) => {
    if (!config.mercadoPago.accessToken) throw new HttpError(503, 'pagamento_nao_configurado', 'Pagamento ainda não está configurado.');
    const input = await parseJson(c, cardInput);
    const ticket = readTicket(config, input.ticket);
    const amountCents = planPrice(ticket.plan, ticket.cycle);
    const plan = PLAN_TABLE[ticket.plan];

    let mpPayment;
    try {
      mpPayment = await mp.createCardPayment({
        transactionAmount: amountCents / 100,
        description: `Assinatura Plantabem — plano ${plan.name} (${ticket.cycle})`,
        token: input.token,
        installments: input.installments,
        paymentMethodId: input.paymentMethodId,
        issuerId: input.issuerId,
        payer: {
          email: input.email,
          identification: input.cpf ? { type: 'CPF', number: input.cpf } : undefined,
        },
        externalReference: String(ticket.customerId),
        metadata: { plan: ticket.plan, cycle: ticket.cycle, customer_id: ticket.customerId, whatsapp: ticket.whatsapp },
        notificationUrl: config.selfUrl ? `${config.selfUrl}/api/webhooks/mercadopago` : undefined,
      });
    } catch (err) {
      const status = err instanceof MercadoPagoApiError ? err.status : 502;
      console.error('[cartão] falha ao criar pagamento:', err);
      throw new HttpError(status >= 400 && status < 500 ? 400 : 502, 'mercadopago_falhou', 'Não foi possível processar o cartão. Confira os dados ou tente outro cartão.');
    }

    await insertPayment(db, mpPayment, {
      customerId: ticket.customerId,
      whatsapp: ticket.whatsapp,
      plan: ticket.plan,
      cycle: ticket.cycle,
      amountCents,
    });
    if (mpPayment.status === 'approved') await notifyIfApproved(db, config, String(mpPayment.id));

    const message = mpPayment.status === 'rejected' ? (REJECTION_LABEL[mpPayment.status_detail] ?? 'O cartão recusou o pagamento. Tente outro cartão ou use o Pix.') : undefined;
    return c.json({ paymentId: String(mpPayment.id), status: mpPayment.status, statusDetail: mpPayment.status_detail, message });
  });

  /**
   * Cartão recorrente: cria a assinatura no Mercado Pago, que cobra o mesmo cartão a cada ciclo sem o
   * cliente precisar renovar. A 1ª cobrança sai em até cerca de 1 hora; quando aprovada (webhook
   * `subscription_authorized_payment`), o cliente é ativado e cada cobrança seguinte renova o plano.
   */
  app.post('/api/checkout/subscription', async (c) => {
    if (!config.mercadoPago.accessToken) throw new HttpError(503, 'pagamento_nao_configurado', 'Pagamento ainda não está configurado.');
    const input = await parseJson(c, subscriptionInput);
    const ticket = readTicket(config, input.ticket);
    if (await getOpenSubscriptionForCustomer(db, ticket.customerId)) {
      throw new HttpError(409, 'assinatura_existente', 'Você já tem uma assinatura com cobrança automática ativa.');
    }
    const amountCents = planPrice(ticket.plan, ticket.cycle);
    const plan = PLAN_TABLE[ticket.plan];

    let subscription;
    try {
      subscription = await mp.createSubscription({
        reason: `Assinatura Plantabem — plano ${plan.name} (${ticket.cycle})`,
        externalReference: String(ticket.customerId),
        payerEmail: input.email,
        cardToken: input.token,
        transactionAmount: amountCents / 100,
        frequencyMonths: ticket.cycle === 'anual' ? 12 : 1,
        backUrl: config.siteUrl,
      });
    } catch (err) {
      const status = err instanceof MercadoPagoApiError ? err.status : 502;
      console.error('[assinatura] falha ao criar a assinatura:', err);
      throw new HttpError(status >= 400 && status < 500 ? 400 : 502, 'mercadopago_falhou', 'Não foi possível ativar a cobrança automática no cartão. Confira os dados, tente outro cartão ou use o Pix.');
    }

    await insertSubscription(db, subscription, {
      customerId: ticket.customerId,
      whatsapp: ticket.whatsapp,
      plan: ticket.plan,
      cycle: ticket.cycle,
      amountCents,
      payerEmail: input.email,
    });
    return c.json({ subscriptionId: String(subscription.id), status: subscription.status });
  });

  app.get('/api/checkout/status/:id', async (c) => {
    const id = c.req.param('id');
    const t = c.req.query('t') ?? '';
    const ticket = readTicket(config, t);
    const local = await getByMpId(db, id);
    if (!local || local.customerId !== ticket.customerId) throw new HttpError(404, 'nao_encontrado', 'Pagamento não encontrado.');

    // Não depende só do webhook: confere direto na API do Mercado Pago enquanto o cliente espera na tela.
    if (local.status === 'pending' || local.status === 'in_process') {
      try {
        const mpPayment = await mp.getPayment(id);
        const updated = await updateStatusFromMp(db, mpPayment);
        if (updated?.status === 'approved') await notifyIfApproved(db, config, id);
        return c.json({ status: updated?.status ?? local.status });
      } catch (err) {
        console.error('[status] falha ao consultar o Mercado Pago:', err);
        return c.json({ status: local.status });
      }
    }
    return c.json({ status: local.status });
  });

  return app;
}
