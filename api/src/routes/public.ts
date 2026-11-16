import { Hono, type MiddlewareHandler } from 'hono';
import { get, run, transaction } from '../db.ts';
import { nowISO } from '../lib/dates.ts';
import { HttpError, parseJson } from '../lib/errors.ts';
import { signupInput } from '../lib/schemas.ts';
import { CYCLES, MAX_PLANTS, PLAN_LIST, planPrice } from '../plans.ts';
import { WEEKDAYS, type AppEnv, type Deps } from '../types.ts';

export function publicRoutes({ db, config, services }: Deps, signupLimiter: MiddlewareHandler) {
  const app = new Hono<AppEnv>();

  app.get('/health', (c) => {
    get(db, 'SELECT 1');
    return c.json({ ok: true });
  });

  app.get('/config', (c) =>
    c.json({
      paymentLink: config.paymentLink,
      whatsappNumber: config.whatsappNumber,
    }),
  );

  /** Tabela de planos (pública) — o site monta a escolha de plano a partir daqui. */
  app.get('/plans', (c) =>
    c.json({
      currency: 'BRL',
      plans: PLAN_LIST,
      cycles: CYCLES,
      weekdays: WEEKDAYS,
      enterprise: { minPlants: MAX_PLANTS + 1, price: null, note: 'Sob consulta' },
    }),
  );

  app.post('/signup', signupLimiter, async (c) => {
    const input = await parseJson(c, signupInput);

    const existing = get<{ id: number }>(
      db,
      `SELECT id FROM customers WHERE whatsapp = ? AND status != 'cancelado' LIMIT 1`,
      input.whatsapp,
    );
    if (existing) {
      throw new HttpError(
        409,
        'whatsapp_ja_cadastrado',
        'Já existe um cadastro em andamento com este WhatsApp. Se precisar de ajuda, fale com a gente.',
      );
    }

    const now = nowISO();
    const id = transaction(db, () => {
      const res = run(
        db,
        `INSERT INTO customers (name, whatsapp, email, city, plan, cycle, notice_day, status,
                                lgpd_consent, lgpd_consent_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'aguardando_pagamento', 1, ?, ?, ?)`,
        input.name, input.whatsapp, input.email, input.city, input.plan, input.cycle, input.noticeDay, now, now, now,
      );
      const customerId = Number(res.lastInsertRowid);
      for (const pet of input.pets) {
        run(db, 'INSERT INTO pets (customer_id, species, name) VALUES (?, ?, ?)', customerId, pet.species, pet.name);
      }
      for (const pl of input.plants) {
        run(
          db,
          `INSERT INTO plants (customer_id, nickname, light, pot_type, environment, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          customerId, pl.nickname, pl.light, pl.potType, pl.environment, pl.notes, now, now,
        );
      }
      return customerId;
    });

    const amountCents = planPrice(input.plan, input.cycle);
    const checkout = await services.payment.createCheckout({
      customerId: id,
      name: input.name,
      email: input.email,
      plan: input.plan,
      cycle: input.cycle,
      amountCents,
    });

    return c.json(
      {
        id,
        status: 'aguardando_pagamento' as const,
        plan: input.plan,
        cycle: input.cycle,
        noticeDay: input.noticeDay,
        amountCents,
        paymentLink: checkout.url,
      },
      201,
    );
  });

  return app;
}
