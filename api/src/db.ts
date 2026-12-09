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
  // v3: canal de WhatsApp (Cloud API da Meta) com a IA, ficha da planta e custo da IA.
  // O banco é a memória da IA: a Meta não devolve o histórico das conversas.
  `
  CREATE TABLE wa_contacts (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    phone              TEXT    NOT NULL UNIQUE,            -- wa_id da Meta, só dígitos, com DDI
    profile_name       TEXT,
    customer_id        INTEGER REFERENCES customers(id) ON DELETE SET NULL,
    stage              TEXT    NOT NULL DEFAULT 'novo'
                       CHECK (stage IN ('novo', 'teste', 'cadastro', 'cliente')),
    free_diagnosis_at  TEXT,
    consent_at         TEXT,
    last_inbound_at    TEXT,                               -- janela de 24 h da Meta
    needs_human        INTEGER NOT NULL DEFAULT 0 CHECK (needs_human IN (0, 1)),
    handoff_reason     TEXT,
    paused_notices     INTEGER NOT NULL DEFAULT 0 CHECK (paused_notices IN (0, 1)),
    created_at         TEXT    NOT NULL
  );
  CREATE INDEX idx_wa_contacts_customer ON wa_contacts(customer_id);
  CREATE INDEX idx_wa_contacts_needs_human ON wa_contacts(needs_human);

  CREATE TABLE wa_messages (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    contact_id     INTEGER NOT NULL REFERENCES wa_contacts(id) ON DELETE CASCADE,
    wa_message_id  TEXT    UNIQUE,                          -- idempotência do webhook
    direction      TEXT    NOT NULL CHECK (direction IN ('in', 'out')),
    author         TEXT    NOT NULL CHECK (author IN ('cliente', 'ia', 'equipe')),
    type           TEXT    NOT NULL CHECK (type IN ('text', 'image', 'interactive', 'template', 'outro')),
    body           TEXT,
    payload        TEXT,                                    -- id do botão tocado
    media_id       TEXT,                                    -- id da mídia na Meta (entrada)
    media_path     TEXT,                                    -- relativo ao diretório de mídia
    status         TEXT    NOT NULL CHECK (status IN ('recebida', 'enviada', 'entregue', 'lida', 'falhou')),
    processed_at   TEXT,                                    -- entrada já tratada pela fila
    staff_user_id  INTEGER REFERENCES staff_users(id) ON DELETE SET NULL,
    created_at     TEXT    NOT NULL
  );
  CREATE INDEX idx_wa_messages_contact ON wa_messages(contact_id, id);
  CREATE INDEX idx_wa_messages_pending ON wa_messages(processed_at) WHERE direction = 'in';

  CREATE TABLE plant_photos (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    plant_id       INTEGER NOT NULL REFERENCES plants(id) ON DELETE CASCADE,
    media_path     TEXT    NOT NULL,
    wa_message_id  TEXT,
    created_at     TEXT    NOT NULL
  );
  CREATE INDEX idx_plant_photos_plant ON plant_photos(plant_id);

  CREATE TABLE plant_records (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    plant_id    INTEGER NOT NULL REFERENCES plants(id) ON DELETE CASCADE,
    kind        TEXT    NOT NULL CHECK (kind IN ('cadastro', 'foto', 'diagnostico', 'feito', 'orientacao')),
    title       TEXT    NOT NULL,
    text        TEXT,
    health      TEXT    CHECK (health IS NULL OR health IN ('bem', 'atencao', 'analise')),
    photo_id    INTEGER REFERENCES plant_photos(id) ON DELETE SET NULL,
    source      TEXT    NOT NULL CHECK (source IN ('ia', 'equipe', 'cliente')),
    created_at  TEXT    NOT NULL
  );
  CREATE INDEX idx_plant_records_plant ON plant_records(plant_id, id);

  -- Sem dados pessoais: sobrevive à exclusão do contato (contact_id vira NULL).
  CREATE TABLE ai_runs (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    contact_id          INTEGER REFERENCES wa_contacts(id) ON DELETE SET NULL,
    model               TEXT    NOT NULL,
    input_tokens        INTEGER NOT NULL DEFAULT 0,
    output_tokens       INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens   INTEGER NOT NULL DEFAULT 0,
    cache_write_tokens  INTEGER NOT NULL DEFAULT 0,
    created_at          TEXT    NOT NULL
  );
  CREATE INDEX idx_ai_runs_created ON ai_runs(created_at);

  ALTER TABLE plants ADD COLUMN health TEXT CHECK (health IS NULL OR health IN ('bem', 'atencao', 'analise'));
  ALTER TABLE plants ADD COLUMN location TEXT;
  ALTER TABLE customers ADD COLUMN source TEXT NOT NULL DEFAULT 'site' CHECK (source IN ('site', 'whatsapp'));
  `,
  // v4: cadastro com o Google (o Google preenche nome e e-mail confirmados).
  `
  ALTER TABLE customers ADD COLUMN google_sub TEXT;
  ALTER TABLE customers ADD COLUMN email_verified_at TEXT;
  CREATE INDEX idx_customers_google_sub ON customers(google_sub);
  `,
  // v5: área do cliente. Login por código de 6 dígitos enviado no WhatsApp (ou
  // pela conta Google já ligada ao cadastro) e sessão própria, separada da equipe.
  `
  CREATE TABLE customer_login_codes (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id  INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    code_hash    TEXT    NOT NULL,
    attempts     INTEGER NOT NULL DEFAULT 0,
    expires_at   TEXT    NOT NULL,
    used_at      TEXT,
    created_at   TEXT    NOT NULL
  );
  CREATE INDEX idx_customer_login_codes_customer ON customer_login_codes(customer_id, id);
  CREATE TABLE customer_sessions (
    token_hash   TEXT    PRIMARY KEY,
    customer_id  INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    created_at   TEXT    NOT NULL,
    expires_at   TEXT    NOT NULL
  );
  CREATE INDEX idx_customer_sessions_expires ON customer_sessions(expires_at);
  `,
  // v6: diagnósticos guardados por contato (inclusive o grátis, sem planta) e controle do aviso semanal.
  `
  CREATE TABLE wa_diagnoses (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    contact_id  INTEGER NOT NULL REFERENCES wa_contacts(id) ON DELETE CASCADE,
    plant_id    INTEGER REFERENCES plants(id) ON DELETE SET NULL,
    health      TEXT    NOT NULL CHECK (health IN ('bem', 'atencao', 'analise')),
    toxicity    TEXT    NOT NULL,
    title       TEXT    NOT NULL,
    guidance    TEXT,
    media_paths TEXT    NOT NULL DEFAULT '[]',               -- JSON: caminhos relativos ao diretório de mídia
    created_at  TEXT    NOT NULL
  );
  CREATE INDEX idx_wa_diagnoses_contact ON wa_diagnoses(contact_id, id);
  ALTER TABLE customers ADD COLUMN last_notice_at TEXT;
  `,
  // v7: funil de venda no WhatsApp — quando a oferta (com o link) saiu e quando foi o lembrete.
  `
  ALTER TABLE wa_contacts ADD COLUMN offer_sent_at TEXT;
  ALTER TABLE wa_contacts ADD COLUMN followup_sent_at TEXT;
  `,
  // v8: lembrete do dia ("tirar do sol hoje"): data do último lembrete enviado, para sair uma vez por dia.
  `
  ALTER TABLE customers ADD COLUMN last_day_alert_on TEXT;
  `,
  // v9: lembrete de rega com botões ("Já reguei" / "Me lembra mais tarde"): dia do último lembrete
  // enviado para a rotina e, se o cliente pediu para lembrar depois, quando mandar de novo.
  `
  ALTER TABLE reminders ADD COLUMN water_alert_on TEXT;
  ALTER TABLE reminders ADD COLUMN water_snooze_until TEXT;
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
