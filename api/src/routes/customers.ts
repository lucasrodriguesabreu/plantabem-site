import { Hono } from 'hono';
import { z } from 'zod';
import { all, get, run, transaction } from '../db.ts';
import { addDays, monthStartISO, nowISO, todayISO } from '../lib/dates.ts';
import { HttpError, notFound, parseId, parseJson, parseQuery } from '../lib/errors.ts';
import { CUSTOMER_COLS, INTERACTION_COLS, PLANT_COLS, REMINDER_COLS, customerOut, plain } from '../lib/mappers.ts';
import { dateISO, interactionInput, plantCreateInput } from '../lib/schemas.ts';
import { purgeContacts } from './conversations.ts';
import { CYCLE_DAYS, CYCLE_MONTHS, PLAN_TABLE } from '../plans.ts';
import { CUSTOMER_STATUS, type AppEnv, type Cycle, type Deps, type PlanId } from '../types.ts';

const listQuery = z.object({
  status: z.enum(CUSTOMER_STATUS, { error: 'Status inválido.' }).optional(),
  q: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const statusInput = z
  .object({
    status: z.enum(CUSTOMER_STATUS, { error: 'Status inválido (aguardando_pagamento, ativo ou cancelado).' }),
    reason: z.string().trim().max(500).optional(),
    /** Opcional ao ativar: data em que o 1º pagamento foi feito (padrão: hoje). */
    startDate: dateISO.optional(),
  })
  .refine((v) => v.status !== 'cancelado' || (v.reason?.length ?? 0) >= 3, {
    message: 'Informe o motivo do cancelamento.',
    path: ['reason'],
  });

type CustomerRow = {
  id: number;
  status: (typeof CUSTOMER_STATUS)[number];
  plan: PlanId;
  cycle: Cycle;
  startDate: string | null;
  renewalDate: string | null;
  monthsPaid: number;
  lgpdConsent: number;
};

export function customerRoutes({ db, config }: Deps) {
  const app = new Hono<AppEnv>();

  const loadCustomer = (id: number) => {
    const row = get<CustomerRow>(db, `SELECT ${CUSTOMER_COLS} FROM customers c WHERE c.id = ?`, id);
    if (!row) throw notFound('Cliente');
    return row;
  };

  app.get('/', (c) => {
    const { status, q, limit, offset } = parseQuery(c, listQuery);
    const where: string[] = [];
    const params: unknown[] = [];
    if (status) {
      where.push('c.status = ?');
      params.push(status);
    }
    if (q) {
      const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      const digits = q.replace(/\D/g, '');
      where.push(
        `(c.name LIKE ? ESCAPE '\\' OR c.email LIKE ? ESCAPE '\\' OR c.city LIKE ? ESCAPE '\\'${digits ? ' OR c.whatsapp LIKE ?' : ''})`,
      );
      params.push(like, like, like);
      if (digits) params.push(`%${digits}%`);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = get<{ n: number }>(db, `SELECT COUNT(*) AS n FROM customers c ${whereSql}`, ...params)!.n;
    const items = all<CustomerRow>(
      db,
      `SELECT ${CUSTOMER_COLS},
              (SELECT COUNT(*) FROM plants pl WHERE pl.customer_id = c.id) AS plantCount,
              (SELECT COUNT(*) FROM pets pe WHERE pe.customer_id = c.id) AS petCount,
              (SELECT COALESCE(SUM(i.minutes), 0) FROM interactions i
                WHERE i.customer_id = c.id AND i.date >= ?) AS minutesThisMonth
         FROM customers c ${whereSql}
        ORDER BY c.created_at DESC, c.id DESC
        LIMIT ? OFFSET ?`,
      monthStartISO(),
      ...params,
      limit,
      offset,
    ).map(customerOut);
    return c.json({ items, total, limit, offset });
  });

  app.get('/:id', (c) => {
    const id = parseId(c);
    const customer = customerOut(loadCustomer(id));
    const pets = all<object>(db, 'SELECT id, species, name FROM pets WHERE customer_id = ? ORDER BY id', id).map(plain);
    const reminders = all<{ plantId: number }>(
      db,
      `SELECT ${REMINDER_COLS} FROM reminders r JOIN plants pl ON pl.id = r.plant_id
        WHERE pl.customer_id = ? ORDER BY r.next_date, r.id`,
      id,
    ).map(plain);
    const records = all<{ plantId: number; photoId: number | null }>(
      db,
      `SELECT pr.id, pr.plant_id AS plantId, pr.kind, pr.title, pr.text, pr.health, pr.photo_id AS photoId,
              pr.source, pr.created_at AS createdAt
         FROM plant_records pr JOIN plants pl ON pl.id = pr.plant_id
        WHERE pl.customer_id = ? ORDER BY pr.id DESC`,
      id,
    ).map((r) => ({ ...r, photoUrl: r.photoId ? `/api/whatsapp/photos/${r.photoId}` : null }));
    const photos = all<{ plantId: number; id: number }>(
      db,
      `SELECT ph.id, ph.plant_id AS plantId, ph.created_at AS createdAt
         FROM plant_photos ph JOIN plants pl ON pl.id = ph.plant_id
        WHERE pl.customer_id = ? ORDER BY ph.id DESC`,
      id,
    ).map((ph) => ({ ...ph, url: `/api/whatsapp/photos/${ph.id}` }));
    const plants = all<{ id: number }>(db, `SELECT ${PLANT_COLS} FROM plants pl WHERE pl.customer_id = ? ORDER BY pl.id`, id).map(
      (pl) => ({
        ...pl,
        reminders: reminders.filter((r) => r.plantId === pl.id),
        records: records.filter((r) => r.plantId === pl.id),
        photos: photos.filter((ph) => ph.plantId === pl.id),
      }),
    );
    const contacts = all<{ needsHuman: number }>(
      db,
      `SELECT id, phone, stage, needs_human AS needsHuman, handoff_reason AS handoffReason, last_inbound_at AS lastInboundAt
         FROM wa_contacts WHERE customer_id = ? ORDER BY id`,
      id,
    ).map((ct) => ({ ...ct, needsHuman: ct.needsHuman === 1 }));
    const interactions = all<object>(
      db,
      `SELECT ${INTERACTION_COLS} FROM interactions i WHERE i.customer_id = ? ORDER BY i.date DESC, i.id DESC`,
      id,
    ).map(plain);
    const minutesThisMonth = get<{ m: number }>(
      db,
      'SELECT COALESCE(SUM(minutes), 0) AS m FROM interactions WHERE customer_id = ? AND date >= ?',
      id,
      monthStartISO(),
    )!.m;
    return c.json({ customer, pets, plants, interactions, minutesThisMonth, contacts });
  });

  app.patch('/:id/status', async (c) => {
    const id = parseId(c);
    const input = await parseJson(c, statusInput);
    const current = loadCustomer(id);
    const now = nowISO();

    if (input.status === 'cancelado') {
      run(
        db,
        `UPDATE customers SET status = 'cancelado', cancel_reason = ?, cancelled_at = ?, updated_at = ? WHERE id = ?`,
        input.reason,
        now,
        now,
        id,
      );
    } else if (input.status === 'ativo') {
      // 1ª ativação: marca início e o 1º ciclo pago (1 mês no mensal, 12 no anual);
      // a renovação vence 30 ou 365 dias depois, conforme o ciclo.
      const startDate = current.startDate ?? input.startDate ?? todayISO();
      const renewalDate = current.renewalDate ?? addDays(startDate, CYCLE_DAYS[current.cycle]);
      run(
        db,
        `UPDATE customers SET status = 'ativo', start_date = ?, renewal_date = ?, months_paid = MAX(months_paid, ?),
                cancel_reason = NULL, cancelled_at = NULL, updated_at = ? WHERE id = ?`,
        startDate,
        renewalDate,
        CYCLE_MONTHS[current.cycle],
        now,
        id,
      );
    } else {
      run(db, `UPDATE customers SET status = 'aguardando_pagamento', updated_at = ? WHERE id = ?`, now, id);
    }
    return c.json({ customer: customerOut(loadCustomer(id)) });
  });

  /** Registra o pagamento de mais um ciclo — mês ou ano (manual até existir integração de pagamento). */
  app.post('/:id/renew', (c) => {
    const id = parseId(c);
    const current = loadCustomer(id);
    if (current.status !== 'ativo') {
      throw new HttpError(409, 'status_invalido', 'Só é possível renovar clientes ativos.');
    }
    const base = current.renewalDate ?? todayISO();
    run(
      db,
      'UPDATE customers SET months_paid = months_paid + ?, renewal_date = ?, updated_at = ? WHERE id = ?',
      CYCLE_MONTHS[current.cycle],
      addDays(base, CYCLE_DAYS[current.cycle]),
      nowISO(),
      id,
    );
    return c.json({ customer: customerOut(loadCustomer(id)) });
  });

  /**
   * Pedido de exclusão (LGPD): apaga cliente, pets, plantas, lembretes, interações,
   * a ficha (registros e fotos), as conversas do WhatsApp e os arquivos de foto em disco.
   */
  app.delete('/:id', (c) => {
    const id = parseId(c);
    loadCustomer(id);
    const contactIds = all<{ id: number }>(db, 'SELECT id FROM wa_contacts WHERE customer_id = ?', id).map((r) => r.id);
    const photoPaths = all<{ p: string }>(
      db,
      'SELECT media_path AS p FROM plant_photos WHERE plant_id IN (SELECT id FROM plants WHERE customer_id = ?)',
      id,
    ).map((r) => r.p);
    const removeFiles = transaction(db, () => {
      // As FKs têm ON DELETE CASCADE; os DELETEs explícitos deixam a intenção clara.
      run(db, 'DELETE FROM plant_records WHERE plant_id IN (SELECT id FROM plants WHERE customer_id = ?)', id);
      run(db, 'DELETE FROM plant_photos WHERE plant_id IN (SELECT id FROM plants WHERE customer_id = ?)', id);
      const remove = purgeContacts(db, config.mediaDir, contactIds, photoPaths);
      run(db, 'DELETE FROM reminders WHERE plant_id IN (SELECT id FROM plants WHERE customer_id = ?)', id);
      run(db, 'DELETE FROM plants WHERE customer_id = ?', id);
      run(db, 'DELETE FROM pets WHERE customer_id = ?', id);
      run(db, 'DELETE FROM interactions WHERE customer_id = ?', id);
      run(db, 'DELETE FROM customers WHERE id = ?', id);
      return remove;
    });
    removeFiles();
    console.info(`[lgpd] dados do cliente #${id} apagados por staff #${c.get('staff').id}`);
    return c.json({ ok: true, deleted: id });
  });

  app.post('/:id/plants', async (c) => {
    const id = parseId(c);
    const input = await parseJson(c, plantCreateInput);
    const plan = PLAN_TABLE[loadCustomer(id).plan];
    const now = nowISO();
    const plantId = transaction(db, () => {
      const n = get<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM plants WHERE customer_id = ?', id)!.n;
      if (n >= plan.maxPlants) {
        throw new HttpError(
          409,
          'limite_de_plantas',
          `O plano ${plan.name} cobre no máximo ${plan.maxPlants} plantas. Mude o cliente para um plano maior.`,
        );
      }
      return Number(
        run(
          db,
          `INSERT INTO plants (customer_id, nickname, species, light, pot_type, environment, toxicity, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id, input.nickname, input.species, input.light, input.potType, input.environment,
          input.toxicity ?? 'incerta', input.notes, now, now,
        ).lastInsertRowid,
      );
    });
    const plant = get<object>(db, `SELECT ${PLANT_COLS} FROM plants pl WHERE pl.id = ?`, plantId)!;
    return c.json({ plant: plain(plant) }, 201);
  });

  app.post('/:id/interactions', async (c) => {
    const id = parseId(c);
    const input = await parseJson(c, interactionInput);
    loadCustomer(id);
    const staff = c.get('staff');
    const res = run(
      db,
      `INSERT INTO interactions (customer_id, date, minutes, question, topic, answer_summary, staff_user_id, staff_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, input.date ?? todayISO(), input.minutes, input.question, input.topic, input.answerSummary,
      staff.id, staff.name, nowISO(),
    );
    const interaction = get<object>(db, `SELECT ${INTERACTION_COLS} FROM interactions i WHERE i.id = ?`, res.lastInsertRowid)!;
    return c.json({ interaction: plain(interaction) }, 201);
  });

  return app;
}
