import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

export type DB = DatabaseSync;

/**
 * Migrações em ordem. Cada item roda uma única vez; a versão aplicada fica em
 * `PRAGMA user_version`. Para mudar o esquema, acrescente um item novo no fim
 * (nunca edite um item que já rodou em produção).
 */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE customers (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    name                TEXT    NOT NULL,
    whatsapp            TEXT    NOT NULL,
    email               TEXT,
    city                TEXT    NOT NULL,
    status              TEXT    NOT NULL DEFAULT 'aguardando_pagamento'
                        CHECK (status IN ('aguardando_pagamento', 'ativo', 'cancelado')),
    start_date          TEXT,
    renewal_date        TEXT,
    months_paid         INTEGER NOT NULL DEFAULT 0,
    cancel_reason       TEXT,
    cancelled_at        TEXT,
    lgpd_consent        INTEGER NOT NULL CHECK (lgpd_consent = 1),
    lgpd_consent_at     TEXT    NOT NULL,
    created_at          TEXT    NOT NULL,
    updated_at          TEXT    NOT NULL
  );
  CREATE INDEX idx_customers_status   ON customers(status);
  CREATE INDEX idx_customers_whatsapp ON customers(whatsapp);

  CREATE TABLE pets (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id  INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    species      TEXT    NOT NULL CHECK (species IN ('gato', 'cachorro', 'outro')),
    name         TEXT    NOT NULL
  );
  CREATE INDEX idx_pets_customer ON pets(customer_id);

  CREATE TABLE plants (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id        INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    nickname           TEXT    NOT NULL,
    species            TEXT,
    light              TEXT    NOT NULL CHECK (light IN ('sol_direto', 'meia_sombra', 'sombra')),
    pot_type           TEXT    NOT NULL,
    environment        TEXT    NOT NULL CHECK (environment IN ('dentro', 'fora')),
    toxicity           TEXT    NOT NULL DEFAULT 'incerta' CHECK (toxicity IN ('toxica', 'segura', 'incerta')),
    notes              TEXT,
    created_at         TEXT    NOT NULL,
    updated_at         TEXT    NOT NULL
  );
  CREATE INDEX idx_plants_customer ON plants(customer_id);

  CREATE TABLE reminders (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    plant_id        INTEGER NOT NULL REFERENCES plants(id) ON DELETE CASCADE,
    type            TEXT    NOT NULL CHECK (type IN ('rega', 'adubacao', 'revisao')),
    next_date       TEXT    NOT NULL,
    frequency_days  INTEGER CHECK (frequency_days IS NULL OR frequency_days > 0),
    done_at         TEXT,
    created_at      TEXT    NOT NULL
  );
  CREATE INDEX idx_reminders_plant ON reminders(plant_id);
  CREATE INDEX idx_reminders_next  ON reminders(next_date);

  CREATE TABLE staff_users (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    email          TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    name           TEXT    NOT NULL,
    password_hash  TEXT    NOT NULL,
    created_at     TEXT    NOT NULL
  );

  CREATE TABLE interactions (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id     INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    date            TEXT    NOT NULL,
    minutes         INTEGER NOT NULL CHECK (minutes >= 0),
    question        TEXT    NOT NULL,
    topic           TEXT,
    answer_summary  TEXT,
    staff_user_id   INTEGER REFERENCES staff_users(id) ON DELETE SET NULL,
    staff_name      TEXT,
    created_at      TEXT    NOT NULL
  );
  CREATE INDEX idx_interactions_customer ON interactions(customer_id);
  CREATE INDEX idx_interactions_date     ON interactions(date);

  CREATE TABLE sessions (
    token_hash     TEXT    PRIMARY KEY,
    staff_user_id  INTEGER NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
    created_at     TEXT    NOT NULL,
    expires_at     TEXT    NOT NULL
  );
  CREATE INDEX idx_sessions_expires ON sessions(expires_at);
  `,
  // v2: planos por faixa de plantas, ciclo e dia do aviso semanal.
  // Clientes antigos (plano único de até 5 plantas) viram vaso/mensal/seg.
  `
  ALTER TABLE customers ADD COLUMN plan TEXT NOT NULL DEFAULT 'vaso'
    CHECK (plan IN ('vaso', 'varanda', 'jardim'));
  ALTER TABLE customers ADD COLUMN cycle TEXT NOT NULL DEFAULT 'mensal'
    CHECK (cycle IN ('mensal', 'anual'));
  ALTER TABLE customers ADD COLUMN notice_day TEXT NOT NULL DEFAULT 'seg'
    CHECK (notice_day IN ('seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'));
  CREATE INDEX idx_customers_plan ON customers(plan);
  `,
];

export function openDb(dbPath: string): DB {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

function migrate(db: DB) {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let v = row.user_version; v < MIGRATIONS.length; v++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

export function transaction<T>(db: DB, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/** Converte `undefined`/booleanos para valores que o SQLite aceita. */
export function p(...values: unknown[]): SQLInputValue[] {
  return values.map((v) => {
    if (v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return v as SQLInputValue;
  });
}

export function all<T>(db: DB, sql: string, ...params: unknown[]): T[] {
  return db.prepare(sql).all(...p(...params)) as T[];
}

export function get<T>(db: DB, sql: string, ...params: unknown[]): T | undefined {
  return db.prepare(sql).get(...p(...params)) as T | undefined;
}

export function run(db: DB, sql: string, ...params: unknown[]) {
  return db.prepare(sql).run(...p(...params));
}
