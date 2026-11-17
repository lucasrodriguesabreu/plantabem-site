import crypto from 'node:crypto';
import fs from 'node:fs';
import { Hono, type MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import { all, get, run, transaction, type DB } from '../db.ts';
import { addDays, nowISO, todayISO } from '../lib/dates.ts';
import { HttpError, notFound, parseId, parseJson } from '../lib/errors.ts';
import { PLANT_COLS, REMINDER_COLS, plain } from '../lib/mappers.ts';
import { mimeOf, resolveMedia } from '../lib/media.ts';
import { whatsapp as whatsappField } from '../lib/schemas.ts';
import { PLAN_TABLE } from '../plans.ts';
import { localPhoneCandidates } from '../services/assistantTools.ts';
import { GoogleAuthError } from '../services/google.ts';
import { NoopWhatsAppService, maskPhone, toWaNumber } from '../services/whatsapp.ts';
import { ENVIRONMENT, LIGHT, type AppEnv, type CustomerUser, type Deps, type PlanId } from '../types.ts';

/**
 * Área do cliente (`/minha-area` no site).
 *
 * Login sem senha: o cliente informa o WhatsApp do cadastro e recebe um código
 * de 6 dígitos ali mesmo. Quem se cadastrou com o Google também pode entrar com
 * a mesma conta. A sessão é própria (cookie `pb_cliente`), separada da equipe.
 *
 * Toda consulta usa o id do cliente que vem da sessão, nunca da URL: um
 * cliente nunca enxerga dados de outro.
 */

export const CUSTOMER_COOKIE = 'pb_cliente';
const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
/** Códigos pedidos por cliente em 1 h (além do limite por IP). */
const MAX_CODES_PER_HOUR = 5;

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const codeHash = (customerId: number, code: string) => sha256(`${customerId}:${code}`);

const requestCodeInput = z.object({ whatsapp: whatsappField });
const verifyCodeInput = z.object({
  whatsapp: whatsappField,
  code: z
    .string({ error: 'Informe o código.' })
    .transform((v) => v.replace(/\D/g, ''))
    .refine((v) => v.length === 6, 'O código tem 6 números.'),
});
const googleInput = z.object({ credential: z.string().min(10).max(4096) });

const nickname = z.string({ error: 'Apelido: campo obrigatório.' }).trim().min(1, 'Dê um apelido para a planta.').max(60, 'Apelido: máximo de 60 caracteres.');
const potType = z.string({ error: 'Vaso: campo obrigatório.' }).trim().min(1, 'Escolha o tipo de vaso.').max(60);
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo de ${max} caracteres.`)
    .nullish()
    .transform((v) => (v ? v : null));

/** O cliente cadastra e edita os dados de cuidado. Toxicidade e saúde ficam com a equipe e a IA. */
const myPlantCreate = z.object({
  nickname,
  light: z.enum(LIGHT, { error: 'Escolha quanta luz ela recebe.' }),
  potType,
  environment: z.enum(ENVIRONMENT, { error: 'Dentro ou fora de casa?' }),
  location: optional(80),
  notes: optional(1000),
});
const myPlantUpdate = myPlantCreate.partial().refine((o) => Object.keys(o).length > 0, 'Nenhum campo para atualizar.');

type CustomerRow = { id: number; name: string; whatsapp: string; status: string };

function findCustomerByPhone(db: DB, localDigits: string): CustomerRow | undefined {
  const candidates = localPhoneCandidates(toWaNumber(localDigits));
  const marks = candidates.map(() => '?').join(', ');
  return get<CustomerRow>(
    db,
    `SELECT id, name, whatsapp, status FROM customers
      WHERE whatsapp IN (${marks}) AND status != 'cancelado'
      ORDER BY id DESC LIMIT 1`,
    ...candidates,
  );
}

function findSession(db: DB, token: string | undefined): CustomerUser | undefined {
  if (!token) return undefined;
  return get<CustomerUser>(
    db,
    `SELECT c.id, c.name
       FROM customer_sessions s JOIN customers c ON c.id = s.customer_id
      WHERE s.token_hash = ? AND s.expires_at > ? AND c.status != 'cancelado'`,
    sha256(token),
    nowISO(),
  );
}

/** Middleware das rotas do cliente: exige sessão de cliente válida. */
export function requireCustomer(db: DB): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = findSession(db, getCookie(c, CUSTOMER_COOKIE));
    if (!user) throw new HttpError(401, 'nao_autenticado', 'Entre na sua área para continuar.');
    c.set('customer', { id: user.id, name: user.name });
    await next();
  };
}

export function meRoutes({ db, config, services }: Deps, limiter: MiddlewareHandler<AppEnv>) {
  const app = new Hono<AppEnv>();

  const startSession = (c: Parameters<MiddlewareHandler<AppEnv>>[0], customerId: number) => {
    const now = new Date();
    run(db, 'DELETE FROM customer_sessions WHERE expires_at <= ?', now.toISOString());
    const token = crypto.randomBytes(32).toString('base64url');
    const maxAge = config.sessionDays * 24 * 60 * 60;
    run(
      db,
      'INSERT INTO customer_sessions (token_hash, customer_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
      sha256(token),
      customerId,
      now.toISOString(),
      new Date(now.getTime() + maxAge * 1000).toISOString(),
    );
    setCookie(c, CUSTOMER_COOKIE, token, { httpOnly: true, sameSite: 'Lax', secure: config.isProduction, path: '/', maxAge });
  };

  // ---------- Login ----------

  /**
   * Pede um código. A resposta é sempre a mesma, exista ou não um cadastro com
   * esse número, para ninguém descobrir quem é cliente.
   */
  app.post('/login/code', limiter, async (c) => {
    const { whatsapp } = await parseJson(c, requestCodeInput);
    const customer = findCustomerByPhone(db, whatsapp);
    if (customer) {
      const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const recent = get<{ n: number }>(
        db,
        'SELECT COUNT(*) AS n FROM customer_login_codes WHERE customer_id = ? AND created_at > ?',
        customer.id,
        hourAgo,
      )!.n;
      if (recent >= MAX_CODES_PER_HOUR) {
        throw new HttpError(429, 'muitos_codigos', 'Você pediu muitos códigos. Espere um pouco e tente de novo.');
      }
      const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
      const now = new Date();
      transaction(db, () => {
        // Só o código mais novo vale.
        run(db, 'UPDATE customer_login_codes SET used_at = ? WHERE customer_id = ? AND used_at IS NULL', now.toISOString(), customer.id);
        run(
          db,
          'INSERT INTO customer_login_codes (customer_id, code_hash, expires_at, created_at) VALUES (?, ?, ?, ?)',
          customer.id,
          codeHash(customer.id, code),
          new Date(now.getTime() + CODE_TTL_MS).toISOString(),
          now.toISOString(),
        );
      });
      const to = toWaNumber(customer.whatsapp);
      try {
        if (config.loginTemplate) await services.whatsapp.sendTemplate(to, config.loginTemplate, [code]);
        else await services.whatsapp.sendText(to, `Plantabem: seu código de acesso é ${code}. Ele vale por 10 minutos. Não passe este código para ninguém.`);
      } catch (err) {
        console.error(`[minha-area] falha ao enviar código para ${maskPhone(to)}`, err);
        throw new HttpError(502, 'codigo_nao_enviado', 'Não conseguimos enviar o código agora. Tente de novo em instantes.');
      }
      if (config.devLoginCodes && services.whatsapp instanceof NoopWhatsAppService) {
        console.info(`[minha-area:dev] código de ${maskPhone(to)}: ${code}`);
      }
    }
    return c.json({ ok: true, message: 'Se houver um cadastro com este número, o código chega no WhatsApp em instantes.' });
  });

  app.post('/login/verify', limiter, async (c) => {
    const { whatsapp, code } = await parseJson(c, verifyCodeInput);
    const invalid = () => new HttpError(401, 'codigo_invalido', 'Código incorreto ou vencido. Confira ou peça um novo.');
    const customer = findCustomerByPhone(db, whatsapp);
    if (!customer) throw invalid();
    const row = get<{ id: number; codeHash: string; attempts: number }>(
      db,
      `SELECT id, code_hash AS codeHash, attempts FROM customer_login_codes
        WHERE customer_id = ? AND used_at IS NULL AND expires_at > ?
        ORDER BY id DESC LIMIT 1`,
      customer.id,
      nowISO(),
    );
    if (!row) throw invalid();
    const ok = crypto.timingSafeEqual(Buffer.from(row.codeHash), Buffer.from(codeHash(customer.id, code)));
    if (!ok) {
      const attempts = row.attempts + 1;
      run(
        db,
        'UPDATE customer_login_codes SET attempts = ?, used_at = ? WHERE id = ?',
        attempts,
        attempts >= MAX_ATTEMPTS ? nowISO() : null,
        row.id,
      );
      throw invalid();
    }
    run(db, 'UPDATE customer_login_codes SET used_at = ? WHERE id = ?', nowISO(), row.id);
    startSession(c, customer.id);
    return c.json({ user: { id: customer.id, name: customer.name } });
  });

  /** Quem se cadastrou com o Google entra com a mesma conta. */
  app.post('/login/google', limiter, async (c) => {
    const { credential } = await parseJson(c, googleInput);
    if (!services.google.configured) {
      throw new HttpError(503, 'google_nao_configurado', 'Entrar com o Google ainda não está disponível. Use o código pelo WhatsApp.');
    }
    let sub: string;
    try {
      sub = (await services.google.verify(credential)).sub;
    } catch (err) {
      if (err instanceof GoogleAuthError) throw new HttpError(401, 'google_invalido', 'Não conseguimos confirmar sua conta Google. Tente de novo.');
      throw err;
    }
    const customer = get<CustomerRow>(
      db,
      `SELECT id, name, whatsapp, status FROM customers WHERE google_sub = ? AND status != 'cancelado' ORDER BY id DESC LIMIT 1`,
      sub,
    );
    if (!customer) {
      throw new HttpError(404, 'google_sem_cadastro', 'Não achamos um cadastro ligado a esta conta Google. Entre com o código pelo WhatsApp.');
    }
    startSession(c, customer.id);
    return c.json({ user: { id: customer.id, name: customer.name } });
  });

  app.post('/logout', (c) => {
    const token = getCookie(c, CUSTOMER_COOKIE);
    if (token) run(db, 'DELETE FROM customer_sessions WHERE token_hash = ?', sha256(token));
    deleteCookie(c, CUSTOMER_COOKIE, { path: '/', secure: config.isProduction, httpOnly: true, sameSite: 'Lax' });
    return c.json({ ok: true });
  });

  // ---------- Tudo abaixo exige sessão de cliente ----------
  const auth = requireCustomer(db);
  app.use('/', auth);
  app.use('/dashboard', auth);
  app.use('/plants', auth);
  app.use('/plants/*', auth);
  app.use('/reminders/*', auth);
  app.use('/photos/*', auth);

  const ownedPlant = (customerId: number, plantId: number) => {
    const row = get<object>(db, `SELECT ${PLANT_COLS} FROM plants pl WHERE pl.id = ? AND pl.customer_id = ?`, plantId, customerId);
    if (!row) throw notFound('Planta');
    return plain(row);
  };

  const profile = (customerId: number) => {
    const row = get<{
      id: number;
      name: string;
      city: string;
      status: string;
      plan: PlanId;
      cycle: string;
      noticeDay: string;
      renewalDate: string | null;
      startDate: string | null;
    }>(
      db,
      `SELECT id, name, city, status, plan, cycle, notice_day AS noticeDay,
              renewal_date AS renewalDate, start_date AS startDate
         FROM customers WHERE id = ?`,
      customerId,
    )!;
    const plan = PLAN_TABLE[row.plan];
    return { ...plain(row), planName: plan.name, maxPlants: plan.maxPlants };
  };

  app.get('/', (c) => c.json({ user: profile(c.get('customer').id) }));

  /** Tudo o que a tela inicial da área do cliente mostra, numa chamada só. */
  app.get('/dashboard', (c) => {
    const id = c.get('customer').id;
    const me = profile(id);
    const plants = all<{ toxicity: string; health: string | null }>(
      db,
      `SELECT ${PLANT_COLS},
              (SELECT ph.id FROM plant_photos ph WHERE ph.plant_id = pl.id ORDER BY ph.id DESC LIMIT 1) AS photoId,
              (SELECT pr.title FROM plant_records pr WHERE pr.plant_id = pl.id ORDER BY pr.id DESC LIMIT 1) AS lastRecordTitle,
              (SELECT pr.created_at FROM plant_records pr WHERE pr.plant_id = pl.id ORDER BY pr.id DESC LIMIT 1) AS lastRecordAt
         FROM plants pl WHERE pl.customer_id = ? ORDER BY pl.id`,
      id,
    ).map(plain);
    const pets = all<object>(db, 'SELECT id, species, name FROM pets WHERE customer_id = ? ORDER BY id', id).map(plain);

    const today = todayISO();
    const until = addDays(today, 7);
    const reminders = all<{ nextDate: string }>(
      db,
      `SELECT ${REMINDER_COLS}, pl.nickname AS plantNickname
         FROM reminders r JOIN plants pl ON pl.id = r.plant_id
        WHERE pl.customer_id = ? AND r.next_date <= ?
          AND (r.frequency_days IS NOT NULL OR r.done_at IS NULL)
        ORDER BY r.next_date, r.id`,
      id,
      until,
    ).map((r) => ({ ...plain(r), overdue: r.nextDate < today }));

    const recent = all<object>(
      db,
      `SELECT pr.id, pr.plant_id AS plantId, pl.nickname AS plantNickname, pr.kind, pr.title, pr.text,
              pr.health, pr.photo_id AS photoId, pr.source, pr.created_at AS createdAt
         FROM plant_records pr JOIN plants pl ON pl.id = pr.plant_id
        WHERE pl.customer_id = ?
        ORDER BY pr.id DESC LIMIT 8`,
      id,
    ).map(plain);

    const count = (key: 'toxicity' | 'health', value: string | null) => plants.filter((p) => p[key] === value).length;
    return c.json({
      user: me,
      summary: {
        plants: plants.length,
        maxPlants: me.maxPlants,
        toxica: count('toxicity', 'toxica'),
        segura: count('toxicity', 'segura'),
        incerta: count('toxicity', 'incerta'),
        bem: count('health', 'bem'),
        atencao: count('health', 'atencao'),
        analise: count('health', 'analise'),
        overdue: reminders.filter((r) => r.overdue).length,
        thisWeek: reminders.length,
      },
      plants,
      pets,
      reminders,
      recent,
    });
  });

  app.get('/plants/:id', (c) => {
    const customerId = c.get('customer').id;
    const plant = ownedPlant(customerId, parseId(c));
    const plantId = (plant as { id: number }).id;
    const records = all<object>(
      db,
      `SELECT id, kind, title, text, health, photo_id AS photoId, source, created_at AS createdAt
         FROM plant_records WHERE plant_id = ? ORDER BY id DESC LIMIT 100`,
      plantId,
    ).map(plain);
    const photos = all<object>(
      db,
      'SELECT id, created_at AS createdAt FROM plant_photos WHERE plant_id = ? ORDER BY id DESC LIMIT 30',
      plantId,
    ).map(plain);
    const reminders = all<object>(
      db,
      `SELECT ${REMINDER_COLS} FROM reminders r WHERE r.plant_id = ? ORDER BY r.next_date`,
      plantId,
    ).map(plain);
    return c.json({ plant, records, photos, reminders });
  });

  app.post('/plants', async (c) => {
    const customerId = c.get('customer').id;
    const input = await parseJson(c, myPlantCreate);
    const plan = PLAN_TABLE[profile(customerId).plan];
    const now = nowISO();
    const plantId = transaction(db, () => {
      const n = get<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM plants WHERE customer_id = ?', customerId)!.n;
      if (n >= plan.maxPlants) {
        throw new HttpError(
          409,
          'limite_de_plantas',
          `Seu plano ${plan.name} cobre até ${plan.maxPlants} plantas. Para cadastrar mais, fale com a gente e mude de plano.`,
        );
      }
      const id = Number(
        run(
          db,
          `INSERT INTO plants (customer_id, nickname, light, pot_type, environment, location, notes, toxicity, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'incerta', ?, ?)`,
          customerId, input.nickname, input.light, input.potType, input.environment, input.location, input.notes, now, now,
        ).lastInsertRowid,
      );
      run(
        db,
        `INSERT INTO plant_records (plant_id, kind, title, text, source, created_at)
         VALUES (?, 'cadastro', 'Planta cadastrada na sua área', ?, 'cliente', ?)`,
        id,
        'Mande uma foto dela no WhatsApp para a gente identificar e dizer se é segura para o seu pet.',
        now,
      );
      return id;
    });
    return c.json({ plant: ownedPlant(customerId, plantId) }, 201);
  });

  app.patch('/plants/:id', async (c) => {
    const customerId = c.get('customer').id;
    const id = parseId(c);
    ownedPlant(customerId, id);
    const input = await parseJson(c, myPlantUpdate);
    const cols: Record<string, string> = {
      nickname: 'nickname',
      light: 'light',
      potType: 'pot_type',
      environment: 'environment',
      location: 'location',
      notes: 'notes',
    };
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const [key, col] of Object.entries(cols)) {
      if (key in input && (input as Record<string, unknown>)[key] !== undefined) {
        sets.push(`${col} = ?`);
        values.push((input as Record<string, unknown>)[key]);
      }
    }
    run(db, `UPDATE plants SET ${sets.join(', ')}, updated_at = ? WHERE id = ? AND customer_id = ?`, ...values, nowISO(), id, customerId);
    return c.json({ plant: ownedPlant(customerId, id) });
  });

  /** O cliente marca um cuidado como feito (rega, adubação, revisão). */
  app.post('/reminders/:id/done', (c) => {
    const customerId = c.get('customer').id;
    const id = parseId(c);
    const r = get<{ id: number; plantId: number; nextDate: string; frequencyDays: number | null; type: string }>(
      db,
      `SELECT ${REMINDER_COLS} FROM reminders r JOIN plants pl ON pl.id = r.plant_id WHERE r.id = ? AND pl.customer_id = ?`,
      id,
      customerId,
    );
    if (!r) throw notFound('Lembrete');
    const today = todayISO();
    const next = r.frequencyDays ? addDays(today, r.frequencyDays) : r.nextDate;
    const label: Record<string, string> = { rega: 'Rega feita', adubacao: 'Adubação feita', revisao: 'Revisão feita' };
    transaction(db, () => {
      run(db, 'UPDATE reminders SET done_at = ?, next_date = ? WHERE id = ?', today, next, id);
      run(
        db,
        `INSERT INTO plant_records (plant_id, kind, title, source, created_at) VALUES (?, 'feito', ?, 'cliente', ?)`,
        r.plantId,
        label[r.type] ?? 'Cuidado feito',
        nowISO(),
      );
    });
    const reminder = get<object>(db, `SELECT ${REMINDER_COLS} FROM reminders r WHERE r.id = ?`, id)!;
    return c.json({ reminder: plain(reminder) });
  });

  app.get('/photos/:id', (c) => {
    const row = get<{ mediaPath: string }>(
      db,
      `SELECT ph.media_path AS mediaPath FROM plant_photos ph JOIN plants pl ON pl.id = ph.plant_id
        WHERE ph.id = ? AND pl.customer_id = ?`,
      parseId(c),
      c.get('customer').id,
    );
    if (!row) throw notFound('Foto');
    const abs = resolveMedia(config.mediaDir, row.mediaPath);
    if (!fs.existsSync(abs)) throw notFound('Foto');
    return new Response(fs.readFileSync(abs), {
      headers: { 'Content-Type': mimeOf(row.mediaPath), 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' },
    });
  });

  return app;
}
