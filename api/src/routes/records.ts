import { Hono } from 'hono';
import { all, get, run, transaction } from '../db.ts';
import { addDays, nowISO, todayISO } from '../lib/dates.ts';
import { notFound, parseId, parseJson } from '../lib/errors.ts';
import { deleteMediaFile } from '../lib/media.ts';
import { PLANT_COLS, REMINDER_COLS, plain } from '../lib/mappers.ts';
import { plantUpdateInput, reminderCreateInput, reminderUpdateInput } from '../lib/schemas.ts';
import type { AppEnv, Deps } from '../types.ts';

const PLANT_FIELDS = {
  nickname: 'nickname',
  species: 'species',
  light: 'light',
  potType: 'pot_type',
  environment: 'environment',
  toxicity: 'toxicity',
  notes: 'notes',
} as const;

const REMINDER_FIELDS = {
  type: 'type',
  nextDate: 'next_date',
  frequencyDays: 'frequency_days',
  doneAt: 'done_at',
} as const;

/** Monta "col = ?" só para os campos presentes no corpo (PATCH parcial). */
function setClause(input: Record<string, unknown>, fields: Record<string, string>) {
  const cols: string[] = [];
  const values: unknown[] = [];
  for (const [key, col] of Object.entries(fields)) {
    if (key in input && input[key] !== undefined) {
      cols.push(`${col} = ?`);
      values.push(input[key]);
    }
  }
  return { sql: cols.join(', '), values };
}

/** Rotas de plantas, lembretes e interações por id. */
export function recordRoutes({ db, config }: Deps) {
  const app = new Hono<AppEnv>();

  const loadPlant = (id: number) => {
    const row = get<object>(db, `SELECT ${PLANT_COLS} FROM plants pl WHERE pl.id = ?`, id);
    if (!row) throw notFound('Planta');
    return plain(row);
  };
  const loadReminder = (id: number) => {
    const row = get<{ nextDate: string; frequencyDays: number | null }>(
      db,
      `SELECT ${REMINDER_COLS} FROM reminders r WHERE r.id = ?`,
      id,
    );
    if (!row) throw notFound('Lembrete');
    return plain(row);
  };

  // ---------- Plantas ----------
  app.patch('/plants/:id', async (c) => {
    const id = parseId(c);
    const input = await parseJson(c, plantUpdateInput);
    loadPlant(id);
    const { sql, values } = setClause(input, PLANT_FIELDS);
    run(db, `UPDATE plants SET ${sql}, updated_at = ? WHERE id = ?`, ...values, nowISO(), id);
    return c.json({ plant: loadPlant(id) });
  });

  /** Remove só esta planta: lembretes, histórico e fotos da ficha saem junto (ON DELETE CASCADE). */
  app.delete('/plants/:id', (c) => {
    const id = parseId(c);
    loadPlant(id);
    // Fotos que só existem na ficha (área do cliente). As que vieram pelo WhatsApp continuam na conversa.
    const files = all<{ p: string }>(
      db,
      `SELECT DISTINCT ph.media_path AS p FROM plant_photos ph
        WHERE ph.plant_id = ?
          AND NOT EXISTS (SELECT 1 FROM wa_messages m WHERE m.media_path = ph.media_path)
          AND NOT EXISTS (SELECT 1 FROM plant_photos o WHERE o.media_path = ph.media_path AND o.plant_id != ph.plant_id)`,
      id,
    ).map((r) => r.p);
    transaction(db, () => {
      // Sem isto o diagnóstico ficaria sem planta e a IA poderia usá-lo na próxima que o cliente cadastrar.
      run(db, 'DELETE FROM wa_diagnoses WHERE plant_id = ?', id);
      run(db, 'DELETE FROM plants WHERE id = ?', id);
    });
    // Arquivos só depois do banco: se o DELETE falhar, nada some do disco.
    for (const rel of files) deleteMediaFile(config.mediaDir, rel);
    console.info(`[planta] planta #${id} removida por staff #${c.get('staff').id}`);
    return c.json({ ok: true });
  });

  // ---------- Lembretes ----------
  /** Lembretes pendentes até 7 dias à frente (inclui atrasados), de clientes não cancelados. */
  app.get('/reminders/week', (c) => {
    const today = todayISO();
    const until = addDays(today, 7);
    const items = all<{ nextDate: string }>(
      db,
      `SELECT ${REMINDER_COLS}, pl.nickname AS plantNickname, pl.species AS plantSpecies,
              cu.id AS customerId, cu.name AS customerName, cu.whatsapp AS customerWhatsapp
         FROM reminders r
         JOIN plants pl ON pl.id = r.plant_id
         JOIN customers cu ON cu.id = pl.customer_id
        WHERE r.next_date <= ?
          AND (r.frequency_days IS NOT NULL OR r.done_at IS NULL)
          AND cu.status != 'cancelado'
        ORDER BY r.next_date, r.id`,
      until,
    ).map((r) => ({ ...r, overdue: r.nextDate < today }));
    return c.json({ from: today, until, items });
  });

  app.get('/reminders/:id', (c) => c.json({ reminder: loadReminder(parseId(c)) }));

  app.post('/reminders', async (c) => {
    const input = await parseJson(c, reminderCreateInput);
    loadPlant(input.plantId);
    const res = run(
      db,
      'INSERT INTO reminders (plant_id, type, next_date, frequency_days, created_at) VALUES (?, ?, ?, ?, ?)',
      input.plantId,
      input.type,
      input.nextDate,
      input.frequencyDays,
      nowISO(),
    );
    return c.json({ reminder: loadReminder(Number(res.lastInsertRowid)) }, 201);
  });

  app.patch('/reminders/:id', async (c) => {
    const id = parseId(c);
    const input = await parseJson(c, reminderUpdateInput);
    loadReminder(id);
    const { sql, values } = setClause(input, REMINDER_FIELDS);
    run(db, `UPDATE reminders SET ${sql} WHERE id = ?`, ...values, id);
    return c.json({ reminder: loadReminder(id) });
  });

  /**
   * Marca como feito hoje. Se o lembrete tem frequência, a próxima data passa a
   * ser hoje + frequência; se não, ele sai da lista da semana.
   */
  app.post('/reminders/:id/done', (c) => {
    const id = parseId(c);
    const r = loadReminder(id);
    const today = todayISO();
    const next = r.frequencyDays ? addDays(today, r.frequencyDays) : r.nextDate;
    run(db, 'UPDATE reminders SET done_at = ?, next_date = ? WHERE id = ?', today, next, id);
    return c.json({ reminder: loadReminder(id) });
  });

  app.delete('/reminders/:id', (c) => {
    const id = parseId(c);
    loadReminder(id);
    run(db, 'DELETE FROM reminders WHERE id = ?', id);
    return c.json({ ok: true });
  });

  // ---------- Interações ----------
  app.delete('/interactions/:id', (c) => {
    const id = parseId(c);
    const res = run(db, 'DELETE FROM interactions WHERE id = ?', id);
    if (res.changes === 0) throw notFound('Interação');
    return c.json({ ok: true });
  });

  return app;
}
