import type { Cycle, PlanId } from '../plans.ts';

/**
 * Ponto de extensão de pagamento.
 *
 * Hoje NÃO há integração: a conta no intermediador ainda não foi aberta. O
 * cliente nasce com status `aguardando_pagamento` e o front mostra o link fixo
 * de `PAYMENT_LINK`. A equipe marca o cliente como `ativo` manualmente no
 * painel quando confirmar o pagamento.
 *
 * Quando houver intermediador (ex.: Mercado Pago, Asaas, Stripe), implemente
 * `PaymentService` lendo a chave de uma variável de ambiente:
 *  - `createCheckout` passa a criar uma assinatura/checkout por cliente e
 *    devolver a URL individual (com `customerId` como referência externa);
 *  - uma rota de webhook (ex.: POST /api/webhooks/payment, com verificação de
 *    assinatura) chama a lógica de ativação/renovação que hoje é manual
 *    (PATCH /api/customers/:id/status e POST /api/customers/:id/renew).
 * Depois troque a instância em `createServices()` (src/services/index.ts).
 */
export interface CheckoutRequest {
  customerId: number;
  name: string;
  email: string | null;
  plan: PlanId;
  cycle: Cycle;
  /** Valor a cobrar por ciclo, em centavos (de PLAN_TABLE). */
  amountCents: number;
}

export interface PaymentService {
  /** Devolve a URL onde o cliente paga. Vazio se nada estiver configurado. */
  createCheckout(req: CheckoutRequest): Promise<{ url: string }>;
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
