import crypto from 'node:crypto';
import type { Cycle, PlanId } from '../plans.ts';

/**
 * Ponto de extensão de pagamento.
 *
 * O cobrador de verdade é o app isolado `financeiro` (subdomínio
 * `financeiro.plantabem.com.br`): só ele guarda as credenciais do Mercado Pago
 * e fala com a API deles. Esta API só assina um "ticket" com os dados do
 * cliente (ver `RedirectPaymentService`/`signCheckoutTicket`) e devolve a URL
 * de checkout; quando o Mercado Pago aprova o pagamento, o app financeiro
 * chama de volta `POST /api/internal/payments/confirm` (autenticado pelo
 * header `x-internal-key`), que ativa/renova o cliente.
 *
 * Sem `FINANCEIRO_URL`/`CHECKOUT_LINK_SECRET` configurados, cai no
 * `NoopPaymentService`: o cliente nasce `aguardando_pagamento` e o front mostra
 * o link fixo de `PAYMENT_LINK`; a equipe ativa manualmente pelo painel.
 */
export interface CheckoutRequest {
  customerId: number;
  name: string;
  email: string | null;
  /** WhatsApp do cliente (só dígitos): o financeiro grava junto de cada pagamento, para cruzar os dados. */
  whatsapp: string;
  plan: PlanId;
  cycle: Cycle;
  /** Valor a cobrar por ciclo, em centavos (de PLAN_TABLE). */
  amountCents: number;
}

export interface PaymentService {
  /** Devolve a URL onde o cliente paga. Vazio se nada estiver configurado. */
  createCheckout(req: CheckoutRequest): Promise<{ url: string }>;
  /**
   * Cancela a cobrança recorrente (cartão) do cliente, se houver. Chamado quando a equipe
   * cancela o cliente, para o cartão não continuar sendo cobrado. Opcional: sem integração, nada a fazer.
   */
  cancelSubscription?(customerId: number): Promise<void>;
}

export class NoopPaymentService implements PaymentService {
  private link: string;
  constructor(link: string) {
    this.link = link;
  }

  async createCheckout(req: CheckoutRequest): Promise<{ url: string }> {
    console.info(
      `[payment:noop] checkout para cliente #${req.customerId} (${req.plan}/${req.cycle}, ${req.amountCents} centavos) — usando link fixo${this.link ? '' : ' (não configurado)'}`,
    );
    return { url: this.link };
  }
}

/** O ticket vale só o tempo de concluir o checkout: não precisa sobreviver a reinícios. */
const TICKET_TTL_MS = 30 * 60 * 1000;

export interface CheckoutTicketBody {
  customerId: number;
  plan: PlanId;
  cycle: Cycle;
  name: string;
  email: string | null;
  whatsapp: string;
  exp: number;
}

/**
 * Assina (HMAC-SHA256) os dados do cliente para o app financeiro. O app
 * financeiro confere a assinatura com o mesmo segredo e recalcula o preço a
 * partir de `plan`/`cycle` na própria tabela — nunca confia num valor em reais
 * vindo da URL. Mesmo padrão de `services/google.ts` (signGoogleTicket).
 */
export function signCheckoutTicket(secret: string, body: Omit<CheckoutTicketBody, 'exp'>, now = Date.now()): string {
  const full: CheckoutTicketBody = { ...body, exp: now + TICKET_TTL_MS };
  const data = Buffer.from(JSON.stringify(full)).toString('base64url');
  const mac = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${mac}`;
}

/** Checkout no app financeiro (subdomínio isolado, único a ter as credenciais do Mercado Pago). */
export class RedirectPaymentService implements PaymentService {
  private checkoutUrl: string;
  private linkSecret: string;
  private internalApiKey: string;

  constructor(checkoutUrl: string, linkSecret: string, internalApiKey = '') {
    this.checkoutUrl = checkoutUrl;
    this.linkSecret = linkSecret;
    this.internalApiKey = internalApiKey;
  }

  async createCheckout(req: CheckoutRequest): Promise<{ url: string }> {
    const ticket = signCheckoutTicket(this.linkSecret, {
      customerId: req.customerId,
      plan: req.plan,
      cycle: req.cycle,
      name: req.name,
      email: req.email,
      whatsapp: req.whatsapp,
    });
    const url = new URL('/checkout', this.checkoutUrl);
    url.searchParams.set('t', ticket);
    return { url: url.toString() };
  }

  async cancelSubscription(customerId: number): Promise<void> {
    if (!this.internalApiKey) return;
    const res = await fetch(new URL('/api/internal/subscriptions/cancel', this.checkoutUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-internal-key': this.internalApiKey },
      body: JSON.stringify({ customerId }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`financeiro respondeu ${res.status}`);
  }
}

