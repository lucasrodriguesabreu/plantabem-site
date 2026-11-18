/**
 * Gera o hash da senha do admin (scrypt) a partir do ambiente:
 *   ADMIN_PASSWORD='uma-senha-forte' npm run create-admin
 * A senha nunca é gravada em arquivo; só imprime o hash para você colar em
 * ADMIN_PASSWORD_HASH no .env (ou nas variáveis de ambiente da hospedagem).
 */
import { hashPassword } from '../src/lib/password.ts';

const password = process.env.ADMIN_PASSWORD ?? '';
if (password.length < 10) {
  console.error('Defina ADMIN_PASSWORD com pelo menos 10 caracteres.');
  process.exit(1);
}

const hash = await hashPassword(password);
console.info('Cole isto em ADMIN_PASSWORD_HASH (e defina ADMIN_EMAIL também):\n');
console.info(hash);
