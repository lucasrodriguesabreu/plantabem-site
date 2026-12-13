import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { get, openDb, run } from './db.ts';
import { hashPassword } from './lib/password.ts';

const config = loadConfig();
const db = openDb(config.dbPath);

// Primeiro usuário da equipe em servidores sem terminal (ex.: Hostinger):
// com STAFF_EMAIL e STAFF_PASSWORD definidos e nenhuma pessoa cadastrada, cria a conta.
// Depois do primeiro acesso, apague STAFF_PASSWORD das variáveis de ambiente.
const staffEmail = process.env.STAFF_EMAIL?.trim().toLowerCase();
const staffPassword = process.env.STAFF_PASSWORD;
if (staffEmail && staffPassword && get<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM staff_users')!.n === 0) {
  if (staffPassword.length < 10) {
    console.error('[equipe] STAFF_PASSWORD precisa ter pelo menos 10 caracteres; usuário não criado.');
  } else {
    run(
      db,
      'INSERT INTO staff_users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)',
      staffEmail,
      process.env.STAFF_NAME?.trim() || 'Equipe',
      await hashPassword(staffPassword),
      new Date().toISOString(),
    );
    console.info(`[equipe] primeiro usuário criado: ${staffEmail}. Remova STAFF_PASSWORD das variáveis.`);
  }
}
const app = createApp({ db, config });

const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.info(`Plantabem API ouvindo em http://localhost:${info.port} (banco: ${config.dbPath})`);
  if (config.staticDir) console.info(`Servindo o site de ${config.staticDir}`);
  const offTemplates = [
    ['WHATSAPP_NOTICE_TEMPLATE (aviso semanal)', config.noticeTemplate],
    ['WHATSAPP_DAY_ALERT_TEMPLATE (lembrete do dia)', config.dayAlertTemplate],
    ['WHATSAPP_WATER_TEMPLATE (lembrete de rega)', config.waterAlertTemplate],
  ].filter(([, v]) => !v).map(([k]) => k);
  if (offTemplates.length) console.warn(`Modelos desligados, só chegam a quem falou nas últimas 24 h: ${offTemplates.join(', ')}`);
  console.info(`Modelos do WhatsApp: aviso "${config.noticeTemplate}", dia "${config.dayAlertTemplate}", rega "${config.waterAlertTemplate}"`);
  if (!config.webOrigin) console.warn('WEB_ORIGIN vazio: CORS desativado (o front precisa estar na mesma origem).');
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
