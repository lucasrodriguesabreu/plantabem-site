import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { z } from 'zod';
import type { Config } from '../config.ts';
import type { DB } from '../db.ts';
import { parseQuery } from '../lib/errors.ts';
import { adoptExternalPayment } from '../lib/externalPayments.ts';
import { insertPayment, listPayments, updateStatusFromMp } from '../lib/paymentsStore.ts';
import { syncSubscription } from '../lib/subscriptionCharges.ts';
import { listOpenSubscriptions } from '../lib/subscriptionsStore.ts';
import { CYCLES, PLANS, type Cycle, type PlanId } from '../plans.ts';
import { renderExtratoPage } from '../pages/extratoPage.ts';
import { renderLoginPage } from '../pages/loginPage.ts';
import { hasValidSession, requireAdmin, SESSION_COOKIE } from './auth.ts';
import { MercadoPagoClient, type MpPayment } from '../services/mercadopago.ts';

export interface PaymentsDeps {
  db: DB;
  config: Config;
  mp: MercadoPagoClient;
}

const listQuery = z.object({
  status: z.string().trim().max(40).optional(),
  q: z.string().trim().max(120).optional(),
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  offset: z.coerce.number().int().min(0).default(0),
});

function isPlanId(v: unknown): v is PlanId {
  return typeof v === 'string' && (PLANS as readonly string[]).includes(v);
}
function isCycle(v: unknown): v is Cycle {
  return typeof v === 'string' && (CYCLES as readonly string[]).includes(v);
}

export function paymentsRoutes({ db, config, mp }: PaymentsDeps) {
  const app = new Hono();

  app.get('/entrar', async (c) => {
    if (await hasValidSession(db, getCookie(c, SESSION_COOKIE))) return c.redirect('/extrato');
    return c.html(renderLoginPage());
  });

  app.get('/extrato', async (c) => {
    if (!(await hasValidSession(db, getCookie(c, SESSION_COOKIE)))) return c.redirect('/entrar');
    return c.html(renderExtratoPage());
  });

  app.use('/api/payments', requireAdmin(db));
  app.use('/api/payments/*', requireAdmin(db));

  app.get('/api/payments', async (c) => {
    const q = parseQuery(c, listQuery);
    const { items, total } = await listPayments(db, q);
    return c.json({ items, total, limit: q.limit, offset: q.offset });
  });

  /**
   * Preenche o extrato com pagamentos que não passaram pelo webhook (ex.: ele
   * caiu, ou o pagamento foi criado antes de o webhook estar configurado).
   * Busca na API do Mercado Pago pelos últimos 30 dias e grava o que faltar.
   */
  app.post('/api/payments/sync', async (c) => {
    if (!config.mercadoPago.accessToken) return c.json({ added: 0, error: 'Mercado Pago não configurado.' }, 503);
    const begin = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    let added = 0;
    let offset = 0;
    const limit = 50;
    for (let page = 0; page < 20; page++) {
      const { results, paging } = await mp.searchPayments({ begin, offset, limit });
      for (const mpPayment of results) {
        added += await upsertFromSearch(db, mpPayment);
      }
      offset += limit;
      if (offset >= paging.total || results.length === 0) break;
    }

    // Cobranças recorrentes que o webhook não entregou: reconsulta cada assinatura em vigor.
    let charges = 0;
    for (const sub of await listOpenSubscriptions(db)) {
      try {
        charges += await syncSubscription(db, config, mp, sub);
      } catch (err) {
        console.error(`[sync] falha ao sincronizar a assinatura ${sub.mpPreapprovalId}:`, err);
      }
    }
    return c.json({ added, charges });
  });

  return app;
}

/** Grava (ou atualiza) um pagamento vindo da busca. Com os metadados que o nosso checkout manda,
 *  usa eles; sem eles (ex.: teste manual no painel do Mercado Pago), adota mesmo assim, para o
 *  extrato não ficar incompleto. */
async function upsertFromSearch(db: DB, mpPayment: MpPayment): Promise<number> {
  const existing = await updateStatusFromMp(db, mpPayment);
  if (existing) return 0; // já existia: só atualizamos o status, não conta como "novo"

  const meta = mpPayment.metadata ?? {};
  const plan = meta.plan;
  const cycle = meta.cycle;
  const customerId = Number(meta.customer_id ?? mpPayment.external_reference);
  if (isPlanId(plan) && isCycle(cycle) && Number.isInteger(customerId) && customerId > 0) {
    await insertPayment(db, mpPayment, {
      customerId,
      whatsapp: typeof meta.whatsapp === 'string' && /^\d{10,13}$/.test(meta.whatsapp) ? meta.whatsapp : null,
      plan,
      cycle,
      amountCents: Math.round(mpPayment.transaction_amount * 100),
    });
  } else {
    await adoptExternalPayment(db, mpPayment);
  }
  return 1;
}
