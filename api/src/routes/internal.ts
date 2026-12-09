import crypto from 'node:crypto';
import { Hono, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import type { Config } from '../config.ts';
import { get } from '../db.ts';
import { activateOrRenewCustomer } from '../lib/billing.ts';
import { HttpError, parseJson } from '../lib/errors.ts';
import { runFollowUps } from '../services/followups.ts';
import { runDayAlerts } from '../services/dayAlerts.ts';
import { runWaterReminders } from '../services/waterReminders.ts';
import { runWeeklyNotices } from '../services/notices.ts';
import type { ConversationDeps } from '../services/conversation.ts';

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

export function internalRoutes(deps: ConversationDeps) {
  const { db } = deps;
  const app = new Hono();

  app.post('/payments/confirm', async (c) => {
    const input = await parseJson(c, confirmInput);
    const customer = get<{ id: number }>(db, 'SELECT id FROM customers WHERE id = ?', input.customerId);
    if (!customer) throw new HttpError(404, 'cliente_nao_encontrado', 'Cliente não encontrado.');
    activateOrRenewCustomer(db, input.customerId);
    console.info(`[pagamento] cliente #${input.customerId} ativado/renovado (Mercado Pago, pagamento ${input.mpPaymentId})`);
    // O financeiro grava estes dois dados junto do pagamento (vencimento do plano e WhatsApp).
    const after = get<{ renewalDate: string | null; whatsapp: string }>(
      db,
      'SELECT renewal_date AS renewalDate, whatsapp FROM customers WHERE id = ?',
      input.customerId,
    )!;
    return c.json({ ok: true, renewalDate: after.renewalDate, whatsapp: after.whatsapp });
  });

  /** Aviso semanal: o cron da hospedagem chama de hora em hora; cada cliente recebe uma vez por semana. */
  // Na mesma chamada saem o lembrete do teste grátis (cerca de 20 h depois da oferta), o lembrete de rega
  // com botões e o lembrete do dia (10 h).
  app.post('/notices/run', async (c) => {
    const weekly = await runWeeklyNotices(deps);
    const lembretes = await runFollowUps(deps);
    const rega = await runWaterReminders(deps);
    const dia = await runDayAlerts(deps);
    return c.json({ ok: true, ...weekly, lembretes, rega, dia });
  });

  return app;
}
