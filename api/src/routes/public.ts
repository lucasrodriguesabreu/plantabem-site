import { Hono, type MiddlewareHandler } from 'hono';
import { get, run, transaction } from '../db.ts';
import { nowISO } from '../lib/dates.ts';
import { HttpError, parseJson } from '../lib/errors.ts';
import { signupInput } from '../lib/schemas.ts';
import { GoogleAuthError, readGoogleTicket, signGoogleTicket } from '../services/google.ts';
import { z } from 'zod';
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
      signupForm: config.signupForm,
      googleClientId: services.google.configured ? config.googleClientId : '',
    }),
  );

  const googleTaken = (sub: string) =>
    get<{ id: number }>(db, `SELECT id FROM customers WHERE google_sub = ? AND status != 'cancelado' LIMIT 1`, sub);
  const GOOGLE_TAKEN = () =>
    new HttpError(
      409,
      'google_ja_cadastrado',
      'Esta conta Google já tem um cadastro em andamento. Se precisar de ajuda, fale com a gente.',
    );

  /**
   * Cadastro com o Google: confere o ID token do botão do Google e devolve nome
   * e e-mail confirmados, mais um comprovante assinado para enviar no /signup.
   */
  app.post('/signup/google', signupLimiter, async (c) => {
    const { credential } = await parseJson(c, z.object({ credential: z.string().min(10).max(4096) }));
    if (!services.google.configured) {
      throw new HttpError(503, 'google_nao_configurado', 'O cadastro com o Google ainda não está disponível. Preencha os dados abaixo.');
    }
    let identity;
    try {
      identity = await services.google.verify(credential);
    } catch (err) {
      if (err instanceof GoogleAuthError) {
        throw new HttpError(401, 'google_invalido', 'Não conseguimos confirmar sua conta Google. Tente de novo ou preencha os dados abaixo.');
      }
      throw err;
    }
    if (!identity.emailVerified) {
      throw new HttpError(400, 'google_email_nao_confirmado', 'O e-mail desta conta Google não está confirmado. Preencha os dados abaixo.');
    }
    if (googleTaken(identity.sub)) throw GOOGLE_TAKEN();
    return c.json({
      name: identity.name,
      email: identity.email,
      picture: identity.picture,
      ticket: signGoogleTicket(config.signupTicketSecret, identity),
    });
  });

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

    // Com o comprovante do Google, o e-mail é o da conta Google (já confirmado).
    let google: { sub: string; email: string } | null = null;
    if (input.googleTicket) {
      google = readGoogleTicket(config.signupTicketSecret, input.googleTicket);
      if (!google) {
        throw new HttpError(
          400,
          'google_expirado',
          'A conexão com o Google expirou. Toque em "Continuar com o Google" de novo ou preencha o e-mail.',
        );
      }
      if (googleTaken(google.sub)) throw GOOGLE_TAKEN();
    }
    const email = google?.email ?? input.email;

    const now = nowISO();
    const id = transaction(db, () => {
      const res = run(
        db,
        `INSERT INTO customers (name, whatsapp, email, city, plan, cycle, notice_day, status,
                                lgpd_consent, lgpd_consent_at, google_sub, email_verified_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'aguardando_pagamento', 1, ?, ?, ?, ?, ?)`,
        input.name, input.whatsapp, email, input.city, input.plan, input.cycle, input.noticeDay, now,
        google?.sub ?? null, google ? now : null, now, now,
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
      email,
      whatsapp: input.whatsapp,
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
