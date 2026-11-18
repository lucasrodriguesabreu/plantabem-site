import crypto from 'node:crypto';
import { Hono, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import type { Config } from '../config.ts';
import { get } from '../db.ts';
import { activateOrRenewCustomer } from '../lib/billing.ts';
import { HttpError, parseJson } from '../lib/errors.ts';
import type { Deps } from '../types.ts';

/**
 * Chamada de servidor a servidor do app `financeiro`: confirma que o Mercado
 * Pago aprovou um pagamento e ativa/renova o cliente. Autenticado pelo header
 * `x-internal-key` (não pela sessão da equipe — o financeiro não tem cookie).
 */
function timingSafeEqualStr(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

export function internalAuth(config: Config): MiddlewareHandler {
  return async (c, next) => {
    const key = c.req.header('x-internal-key') ?? '';
    if (!config.financeiro.internalApiKey) {
      throw new HttpError(503, 'integracao_nao_configurada', 'INTERNAL_API_KEY não configurado.');
    }
    if (!key || !timingSafeEqualStr(key, config.financeiro.internalApiKey)) {
      throw new HttpError(401, 'chave_invalida', 'Chave interna inválida.');
    }
    await next();
  };
}

const confirmInput = z.object({
  customerId: z.coerce.number().int().positive(),
  /** Id do pagamento no Mercado Pago (só para o log). */
  mpPaymentId: z.string().trim().min(1).max(64),
});

export function internalRoutes({ db }: Deps) {
  const app = new Hono();

  app.post('/payments/confirm', async (c) => {
    const input = await parseJson(c, confirmInput);
    const customer = get<{ id: number }>(db, 'SELECT id FROM customers WHERE id = ?', input.customerId);
    if (!customer) throw new HttpError(404, 'cliente_nao_encontrado', 'Cliente não encontrado.');
    activateOrRenewCustomer(db, input.customerId);
    console.info(`[pagamento] cliente #${input.customerId} ativado/renovado (Mercado Pago, pagamento ${input.mpPaymentId})`);
    return c.json({ ok: true });
  });

  return app;
}
