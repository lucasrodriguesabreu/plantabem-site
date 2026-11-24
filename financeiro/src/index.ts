import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db.ts';

const config = loadConfig();

const missingDb = (['host', 'database', 'user', 'password'] as const)
  .filter((key) => !config.mysql[key])
  .map((key) => `DB_${key === 'database' ? 'NAME' : key.toUpperCase()}`);
if (missingDb.length > 0) {
  throw new Error(`variáveis de ambiente do MySQL ausentes: ${missingDb.join(', ')}`);
}

const db = await openDb(config.mysql);

if (!config.mercadoPago.accessToken) {
  console.warn('[financeiro] MP_ACCESS_TOKEN vazio: nenhum pagamento será processado de verdade.');
}
if (!config.checkoutLinkSecret) {
  console.warn('[financeiro] CHECKOUT_LINK_SECRET vazio: nenhum link de checkout da API principal vai ser aceito.');
}
if (!config.adminEmail || !config.adminPasswordHash) {
  console.warn('[financeiro] ADMIN_EMAIL/ADMIN_PASSWORD_HASH vazios: rode "npm run create-admin" para acessar o extrato.');
}

const app = createApp({ db, config });

const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.info(`Plantabem financeiro ouvindo em http://localhost:${info.port} (banco: ${config.mysql.host}/${config.mysql.database})`);
});

function shutdown() {
  server.close(() => {
    db.end().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
