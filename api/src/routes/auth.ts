import crypto from 'node:crypto';
import { Hono, type MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import { get, run, type DB } from '../db.ts';
import { HttpError, parseJson } from '../lib/errors.ts';
import { getDummyHash, verifyPassword } from '../lib/password.ts';
import type { AppEnv, Deps, StaffUser } from '../types.ts';

export const SESSION_COOKIE = 'pb_session';

const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

const loginInput = z.object({
  email: z.string({ error: 'Informe o e-mail.' }).trim().min(1, 'Informe o e-mail.').max(200),
  password: z.string({ error: 'Informe a senha.' }).min(1, 'Informe a senha.').max(200),
});

function findSession(db: DB, token: string | undefined): StaffUser | undefined {
  if (!token) return undefined;
  return get<StaffUser>(
    db,
    `SELECT u.id, u.email, u.name
       FROM sessions s JOIN staff_users u ON u.id = s.staff_user_id
      WHERE s.token_hash = ? AND s.expires_at > ?`,
    hashToken(token),
    new Date().toISOString(),
  );
}

/** Middleware das rotas da equipe: exige sessão válida. */
export function requireStaff(db: DB): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = findSession(db, getCookie(c, SESSION_COOKIE));
    if (!user) throw new HttpError(401, 'nao_autenticado', 'Faça login para continuar.');
    c.set('staff', { id: user.id, email: user.email, name: user.name });
    await next();
  };
}

export function authRoutes({ db, config }: Deps, loginLimiter: MiddlewareHandler) {
  const app = new Hono<AppEnv>();

  app.post('/login', loginLimiter, async (c) => {
    const { email, password } = await parseJson(c, loginInput);
    const user = get<StaffUser & { passwordHash: string }>(
      db,
      'SELECT id, email, name, password_hash AS passwordHash FROM staff_users WHERE email = ?',
      email.toLowerCase(),
    );
    // Sempre roda o scrypt, mesmo sem usuário, para não revelar e-mails cadastrados pelo tempo de resposta.
    const ok = await verifyPassword(password, user?.passwordHash ?? (await getDummyHash()));
    if (!user || !ok) throw new HttpError(401, 'credenciais_invalidas', 'E-mail ou senha incorretos.');

    const now = new Date();
    run(db, 'DELETE FROM sessions WHERE expires_at <= ?', now.toISOString());
    const token = crypto.randomBytes(32).toString('base64url');
    const maxAge = config.sessionDays * 24 * 60 * 60;
    run(
      db,
      'INSERT INTO sessions (token_hash, staff_user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
      hashToken(token),
      user.id,
      now.toISOString(),
      new Date(now.getTime() + maxAge * 1000).toISOString(),
    );
    setCookie(c, SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: config.isProduction,
      path: '/',
      maxAge,
    });
    return c.json({ user: { id: user.id, email: user.email, name: user.name } });
  });

  app.post('/logout', (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) run(db, 'DELETE FROM sessions WHERE token_hash = ?', hashToken(token));
    deleteCookie(c, SESSION_COOKIE, { path: '/', secure: config.isProduction, httpOnly: true, sameSite: 'Lax' });
    return c.json({ ok: true });
  });

  app.get('/me', requireStaff(db), (c) => c.json({ user: c.get('staff') }));

  return app;
}
