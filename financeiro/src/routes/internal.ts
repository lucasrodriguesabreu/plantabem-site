import crypto from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import type { Config } from '../config.ts';
import type { DB } from '../db.ts';
import { HttpError, parseJson } from '../lib/errors.ts';
import { listOpenSubscriptionsForCustomer, updateSubscriptionFromMp } from '../lib/subscriptionsStore.ts';
import { MercadoPagoClient } from '../services/mercadopago.ts';

/**
 * Chamadas de servidor a servidor vindas da API principal, autenticadas pelo
 * mesmo `x-internal-key` que este app usa para falar com ela (`INTERNAL_API_KEY`).
 */
export interface InternalDeps {
  db: DB;
  config: Config;
  mp: MercadoPagoClient;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

const cancelInput = z.object({ customerId: z.coerce.number().int().positive() });

export function internalRoutes({ db, config, mp }: InternalDeps) {
  const app = new Hono();

  app.use('/api/internal/*', async (c, next) => {
    if (!config.internalApiKey) throw new HttpError(503, 'integracao_nao_configurada', 'INTERNAL_API_KEY não configurado.');
    const key = c.req.header('x-internal-key') ?? '';
    if (!key || !timingSafeEqualStr(key, config.internalApiKey)) throw new HttpError(401, 'chave_invalida', 'Chave interna inválida.');
    await next();
  });

  /** Cliente cancelado na API: para a cobrança recorrente no cartão dele. */
  app.post('/api/internal/subscriptions/cancel', async (c) => {
    const { customerId } = await parseJson(c, cancelInput);
    let cancelled = 0;
    for (const sub of await listOpenSubscriptionsForCustomer(db, customerId)) {
      try {
        await updateSubscriptionFromMp(db, await mp.cancelSubscription(sub.mpPreapprovalId));
        cancelled++;
      } catch (err) {
        console.error(`[assinatura] falha ao cancelar ${sub.mpPreapprovalId} no Mercado Pago:`, err);
        throw new HttpError(502, 'mercadopago_falhou', 'Não foi possível cancelar a assinatura no Mercado Pago.');
      }
    }
    return c.json({ ok: true, cancelled });
  });

  return app;
}
