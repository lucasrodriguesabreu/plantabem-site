import mysql, { type PoolConnection, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';

/**
 * MySQL (hospedagem) em vez do SQLite embutido: os dados de pagamento e
 * transações do Mercado Pago precisam sobreviver num banco próprio, fora do
 * disco de cada deploy. A conexão (`DB_HOST`/`DB_PORT`/`DB_NAME`/`DB_USER`/
 * `DB_PASSWORD`) só existe como variável de ambiente — nunca em código.
 */
export type DB = mysql.Pool;

export interface MysqlOptions {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

/** Cada item é a lista de comandos (DDL) daquela versão — roda uma vez só, em ordem. */
export const MIGRATIONS: string[][] = [
  [
    `CREATE TABLE IF NOT EXISTS payments (
      id                 INT AUTO_INCREMENT PRIMARY KEY,
      customer_id        INT NOT NULL,
      mp_payment_id      VARCHAR(64) NOT NULL,
      status             VARCHAR(40) NOT NULL,
      status_detail      VARCHAR(100) NULL,
      payment_method_id  VARCHAR(40) NULL,
      payment_type_id    VARCHAR(20) NULL,
      amount_cents       INT NOT NULL DEFAULT 0,
      installments       INT NULL,
      plan               VARCHAR(20) NOT NULL,
      cycle              VARCHAR(10) NOT NULL,
      payer_email        VARCHAR(200) NULL,
      date_created       VARCHAR(40) NULL,
      date_approved      VARCHAR(40) NULL,
      notified_at        VARCHAR(40) NULL,
      created_at         VARCHAR(40) NOT NULL,
      updated_at         VARCHAR(40) NOT NULL,
      UNIQUE KEY uq_payments_mp_payment_id (mp_payment_id),
      KEY idx_payments_customer (customer_id),
      KEY idx_payments_status (status),
      KEY idx_payments_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS admin_sessions (
      token_hash  VARCHAR(64) PRIMARY KEY,
      created_at  VARCHAR(40) NOT NULL,
      expires_at  VARCHAR(40) NOT NULL,
      KEY idx_admin_sessions_expires (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  ],
  [
    // `whatsapp`: número do cliente (só dígitos, DDD + número) para cruzar com a base da API.
    // `plan_expires_at`: até quando o plano vale depois deste pagamento (data AAAA-MM-DD, igual ao
    // `renewal_date` da API, que devolve o valor ao confirmar o pagamento). Vazio enquanto não aprovado.
    // `subscription_id`: id da assinatura recorrente (`subscriptions.mp_preapproval_id`); vazio = pagamento único.
    `ALTER TABLE payments ADD COLUMN whatsapp VARCHAR(20) NULL AFTER customer_id`,
    `ALTER TABLE payments ADD COLUMN plan_expires_at VARCHAR(40) NULL AFTER date_approved`,
    `ALTER TABLE payments ADD COLUMN subscription_id VARCHAR(64) NULL AFTER plan_expires_at`,
    `ALTER TABLE payments ADD KEY idx_payments_whatsapp (whatsapp)`,
    `ALTER TABLE payments ADD KEY idx_payments_expires (plan_expires_at)`,
    `ALTER TABLE payments ADD KEY idx_payments_subscription (subscription_id)`,
    // Cobrança recorrente no cartão (assinatura do Mercado Pago): uma linha por assinatura;
    // cada cobrança mensal/anual vira uma linha em `payments`.
    `CREATE TABLE IF NOT EXISTS subscriptions (
      id                 INT AUTO_INCREMENT PRIMARY KEY,
      customer_id        INT NOT NULL,
      whatsapp           VARCHAR(20) NULL,
      mp_preapproval_id  VARCHAR(64) NOT NULL,
      status             VARCHAR(40) NOT NULL,
      plan               VARCHAR(20) NOT NULL,
      cycle              VARCHAR(10) NOT NULL,
      amount_cents       INT NOT NULL DEFAULT 0,
      payer_email        VARCHAR(200) NULL,
      next_payment_date  VARCHAR(40) NULL,
      plan_expires_at    VARCHAR(40) NULL,
      cancelled_at       VARCHAR(40) NULL,
      created_at         VARCHAR(40) NOT NULL,
      updated_at         VARCHAR(40) NOT NULL,
      UNIQUE KEY uq_subscriptions_mp (mp_preapproval_id),
      KEY idx_subscriptions_customer (customer_id),
      KEY idx_subscriptions_status (status),
      KEY idx_subscriptions_whatsapp (whatsapp)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  ],
];

/** Erros de "já existe" (coluna/índice/tabela): o DDL do MySQL não é transacional, então uma migração interrompida pode ser retomada. */
const ALREADY_EXISTS = new Set(['ER_DUP_FIELDNAME', 'ER_DUP_KEYNAME', 'ER_TABLE_EXISTS_ERROR']);

export async function openDb(opts: MysqlOptions): Promise<DB> {
  const pool = mysql.createPool({
    host: opts.host,
    port: opts.port,
    database: opts.database,
    user: opts.user,
    password: opts.password,
    waitForConnections: true,
    connectionLimit: 10,
    dateStrings: true,
  });
  await migrate(pool);
  return pool;
}

async function migrate(db: DB): Promise<void> {
  await db.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (version INT PRIMARY KEY, applied_at VARCHAR(40) NOT NULL)`,
  );
  const [rows] = await db.query<RowDataPacket[]>('SELECT MAX(version) AS v FROM schema_migrations');
  const applied = (rows[0]?.v as number | null) ?? -1;
  for (let v = applied + 1; v < MIGRATIONS.length; v++) {
    for (const stmt of MIGRATIONS[v]!) {
      try {
        await db.query(stmt);
      } catch (err) {
        if (!ALREADY_EXISTS.has((err as { code?: string }).code ?? '')) throw err;
      }
    }
    await db.query('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', [v, new Date().toISOString()]);
  }
}

export async function transaction<T>(db: DB, fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/** Converte `undefined` para `null` (o driver recusa `undefined` nos parâmetros). */
export function p(...values: unknown[]): unknown[] {
  return values.map((v) => (v === undefined ? null : v));
}

export async function all<T>(db: DB, sql: string, ...params: unknown[]): Promise<T[]> {
  const [rows] = await db.query<RowDataPacket[]>(sql, p(...params));
  return rows as T[];
}

export async function get<T>(db: DB, sql: string, ...params: unknown[]): Promise<T | undefined> {
  const [rows] = await db.query<RowDataPacket[]>(sql, p(...params));
  return rows[0] as T | undefined;
}

export interface RunResult {
  changes: number;
  lastInsertRowid: number;
}

export async function run(db: DB, sql: string, ...params: unknown[]): Promise<RunResult> {
  const [result] = await db.query<ResultSetHeader>(sql, p(...params));
  return { changes: result.affectedRows, lastInsertRowid: result.insertId };
}

