import crypto from 'node:crypto';

/**
 * Cliente baixo nível da API do Mercado Pago (REST direta por `fetch`, sem SDK
 * — mesmo estilo de `api/src/services/whatsapp.ts`/`google.ts`). Só esta classe
 * conhece o `accessToken`; nunca o logue nem o devolva numa resposta.
 */

export class MercadoPagoApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface MpIdentification {
  type: string;
  number: string;
}

export interface MpPayer {
  email: string;
  first_name?: string;
  last_name?: string;
  identification?: MpIdentification;
}

export interface MpPayment {
  id: number;
  status: string;
  status_detail: string;
  payment_method_id: string;
  payment_type_id: string;
  transaction_amount: number;
  installments: number;
  /** Descrição livre do pagamento. Usada para adivinhar plano/ciclo quando ele não veio do nosso checkout. */
  description?: string;
  external_reference?: string | null;
  payer?: { email?: string };
  metadata?: Record<string, unknown>;
  date_created?: string;
  date_approved?: string | null;
  point_of_interaction?: {
    transaction_data?: {
      qr_code?: string;
      qr_code_base64?: string;
      ticket_url?: string;
    };
  };
}

export interface CreatePixPaymentInput {
  transactionAmount: number;
  description: string;
  payer: MpPayer;
  externalReference: string;
  metadata?: Record<string, unknown>;
  notificationUrl?: string;
  /** Minutos até o QR code expirar. */
  expirationMinutes?: number;
}

export interface CreateCardPaymentInput {
  transactionAmount: number;
  description: string;
  token: string;
  installments: number;
  paymentMethodId: string;
  issuerId?: string | number;
  payer: MpPayer;
  externalReference: string;
  metadata?: Record<string, unknown>;
  notificationUrl?: string;
}

/** Assinatura ("preapproval"): `pending`, `authorized`, `paused` ou `cancelled`. */
export interface MpPreapproval {
  id: string;
  status: string;
  /** Texto livre definido na criação (ex.: "Assinatura Plantabem — plano Vaso (mensal)"). Usado
   *  para adivinhar plano/ciclo quando a assinatura não foi criada pelo nosso checkout. */
  reason?: string;
  external_reference?: string | null;
  payer_email?: string;
  next_payment_date?: string | null;
  date_created?: string;
  auto_recurring?: { transaction_amount?: number; frequency?: number; frequency_type?: string };
}

/** Uma cobrança (parcela) agendada pela assinatura. `payment` aparece quando o Mercado Pago já tentou cobrar. */
export interface MpAuthorizedPayment {
  id: number | string;
  preapproval_id?: string;
  /** `scheduled`, `processed`, `recycling` ou `cancelled`. */
  status?: string;
  transaction_amount?: number;
  payment?: { id?: number | string; status?: string; status_detail?: string };
}

export interface CreateSubscriptionInput {
  reason: string;
  externalReference: string;
  payerEmail: string;
  /** Token do cartão gerado no navegador (Payment Brick). Vale para uma única chamada. */
  cardToken: string;
  transactionAmount: number;
  /** Meses entre cobranças: 1 (mensal) ou 12 (anual). */
  frequencyMonths: number;
  backUrl: string;
}

export interface SearchPaymentsInput {
  begin?: string;
  end?: string;
  offset?: number;
  limit?: number;
}

export interface MercadoPagoOptions {
  accessToken: string;
  webhookSecret?: string;
  fetch?: typeof fetch;
}

export class MercadoPagoClient {
  private accessToken: string;
  private webhookSecret: string;
  private fetch: typeof fetch;
  private base = 'https://api.mercadopago.com';

  constructor(opts: MercadoPagoOptions) {
    this.accessToken = opts.accessToken;
    this.webhookSecret = opts.webhookSecret ?? '';
    this.fetch = opts.fetch ?? fetch;
  }

  private async call(pathname: string, init: RequestInit & { idempotencyKey?: string } = {}): Promise<Response> {
    const { idempotencyKey, ...rest } = init;
    const res = await this.fetch(`${this.base}${pathname}`, {
      ...rest,
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
        ...(idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : {}),
        ...rest.headers,
      },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      let detail = '';
      try {
        const body = (await res.json()) as { message?: string; cause?: { description?: string }[] };
        detail = body.cause?.[0]?.description ?? body.message ?? '';
      } catch {
        // corpo vazio ou não-JSON
      }
      throw new MercadoPagoApiError(res.status, `Mercado Pago ${res.status}${detail ? `: ${detail}` : ''}`);
    }
    return res;
  }

  async createPixPayment(input: CreatePixPaymentInput): Promise<MpPayment> {
    const expiration = new Date(Date.now() + (input.expirationMinutes ?? 30) * 60_000).toISOString();
    const res = await this.call('/v1/payments', {
      method: 'POST',
      idempotencyKey: crypto.randomUUID(),
      body: JSON.stringify({
        transaction_amount: input.transactionAmount,
        description: input.description,
        payment_method_id: 'pix',
        payer: input.payer,
        external_reference: input.externalReference,
        metadata: input.metadata,
        notification_url: input.notificationUrl,
        date_of_expiration: expiration,
      }),
    });
    return (await res.json()) as MpPayment;
  }

  async createCardPayment(input: CreateCardPaymentInput): Promise<MpPayment> {
    const res = await this.call('/v1/payments', {
      method: 'POST',
      idempotencyKey: crypto.randomUUID(),
      body: JSON.stringify({
        transaction_amount: input.transactionAmount,
        description: input.description,
        token: input.token,
        installments: input.installments,
        payment_method_id: input.paymentMethodId,
        issuer_id: input.issuerId,
        payer: input.payer,
        external_reference: input.externalReference,
        metadata: input.metadata,
        notification_url: input.notificationUrl,
      }),
    });
    return (await res.json()) as MpPayment;
  }

  async getPayment(id: string): Promise<MpPayment> {
    const res = await this.call(`/v1/payments/${encodeURIComponent(id)}`);
    return (await res.json()) as MpPayment;
  }

  /**
   * Cria a assinatura recorrente no cartão, já autorizada (sem redirecionar o cliente). O Mercado
   * Pago valida o cartão com uma cobrança mínima estornada e faz a 1ª cobrança em até cerca de 1 hora;
   * as seguintes saem sozinhas a cada ciclo. Sem data final: vale até ser cancelada.
   */
  async createSubscription(input: CreateSubscriptionInput): Promise<MpPreapproval> {
    const res = await this.call('/preapproval', {
      method: 'POST',
      idempotencyKey: crypto.randomUUID(),
      body: JSON.stringify({
        reason: input.reason,
        external_reference: input.externalReference,
        payer_email: input.payerEmail,
        card_token_id: input.cardToken,
        auto_recurring: {
          frequency: input.frequencyMonths,
          frequency_type: 'months',
          transaction_amount: input.transactionAmount,
          currency_id: 'BRL',
        },
        back_url: input.backUrl,
        status: 'authorized',
      }),
    });
    return (await res.json()) as MpPreapproval;
  }

  async getSubscription(id: string): Promise<MpPreapproval> {
    const res = await this.call(`/preapproval/${encodeURIComponent(id)}`);
    return (await res.json()) as MpPreapproval;
  }

  async cancelSubscription(id: string): Promise<MpPreapproval> {
    const res = await this.call(`/preapproval/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'cancelled' }),
    });
    return (await res.json()) as MpPreapproval;
  }

  async getAuthorizedPayment(id: string): Promise<MpAuthorizedPayment> {
    const res = await this.call(`/authorized_payments/${encodeURIComponent(id)}`);
    return (await res.json()) as MpAuthorizedPayment;
  }

  /** Cobranças já geradas por uma assinatura (usada para recuperar o que o webhook não entregou). */
  async searchAuthorizedPayments(preapprovalId: string): Promise<MpAuthorizedPayment[]> {
    const q = new URLSearchParams({ preapproval_id: preapprovalId });
    const res = await this.call(`/authorized_payments/search?${q.toString()}`);
    const body = (await res.json()) as { results?: MpAuthorizedPayment[] };
    return body.results ?? [];
  }

  async searchPayments(input: SearchPaymentsInput): Promise<{ results: MpPayment[]; paging: { total: number; limit: number; offset: number } }> {
    const q = new URLSearchParams({
      sort: 'date_created',
      criteria: 'desc',
      limit: String(input.limit ?? 50),
      offset: String(input.offset ?? 0),
    });
    if (input.begin) {
      q.set('range', 'date_created');
      q.set('begin_date', input.begin);
    }
    if (input.end) q.set('end_date', input.end);
    const res = await this.call(`/v1/payments/search?${q.toString()}`);
    return (await res.json()) as { results: MpPayment[]; paging: { total: number; limit: number; offset: number } };
  }

  /**
   * Confere o header `x-signature` do webhook: `ts=...,v1=...`, HMAC-SHA256 de
   * `id:{dataId};request-id:{x-request-id};ts:{ts};` com a assinatura secreta.
   * Doc: https://www.mercadopago.com.br/developers/pt/docs/checkout-api/webhooks
   */
  verifySignature(xSignature: string | undefined, xRequestId: string | undefined, dataId: string): boolean {
    if (!this.webhookSecret || !xSignature) return false;
    const parts: Record<string, string> = {};
    for (const part of xSignature.split(',')) {
      const [k, v] = part.split('=');
      if (k && v) parts[k.trim()] = v.trim();
    }
    const ts = parts.ts;
    const v1 = parts.v1;
    if (!ts || !v1) return false;
    const manifest = `id:${dataId.toLowerCase()};request-id:${xRequestId ?? ''};ts:${ts};`;
    const expected = crypto.createHmac('sha256', this.webhookSecret).update(manifest).digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(v1);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
}
