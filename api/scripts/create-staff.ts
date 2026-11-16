/**
 * Cria (ou atualiza a senha de) um membro da equipe a partir do ambiente:
 *   STAFF_EMAIL=ana@exemplo.com STAFF_PASSWORD='...' STAFF_NAME=Ana npm run create-staff
 * A senha nunca é gravada em arquivo; só o hash scrypt vai para o banco.
 */
import { loadConfig } from '../src/config.ts';
import { get, openDb, run } from '../src/db.ts';
import { hashPassword } from '../src/lib/password.ts';

const email = process.env.STAFF_EMAIL?.trim().toLowerCase();
const password = process.env.STAFF_PASSWORD ?? '';
const name = process.env.STAFF_NAME?.trim() || email?.split('@')[0] || '';

if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
  console.error('Defina STAFF_EMAIL com um e-mail válido.');
  process.exit(1);
}
if (password.length < 10) {
  console.error('Defina STAFF_PASSWORD com pelo menos 10 caracteres.');
  process.exit(1);
}

const config = loadConfig();
const db = openDb(config.dbPath);
const hash = await hashPassword(password);
const existing = get<{ id: number }>(db, 'SELECT id FROM staff_users WHERE email = ?', email);

if (existing) {
  run(db, 'UPDATE staff_users SET password_hash = ?, name = ? WHERE id = ?', hash, name, existing.id);
  run(db, 'DELETE FROM sessions WHERE staff_user_id = ?', existing.id);
  console.info(`Usuário ${email} já existia: senha atualizada e sessões encerradas.`);
} else {
  run(
    db,
    'INSERT INTO staff_users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)',
    email,
    name,
    hash,
    new Date().toISOString(),
  );
  console.info(`Usuário ${email} criado.`);
}
db.close();
