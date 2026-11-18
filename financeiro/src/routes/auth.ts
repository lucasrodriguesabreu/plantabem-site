import crypto from 'node:crypto';
import { Hono, type MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import type { Config } from '../config.ts';
import { get, run, type DB } from '../db.ts';
import { HttpError, parseJson } from '../lib/errors.ts';
import { getDummyHash, verifyPassword } from '../lib/password.ts';

/**
 * Login do extrato: uma conta só, definida em `ADMIN_EMAIL`/`ADMIN_PASSWORD_HASH`
 * (sem tabela de usuários — crie/gere o hash com `npm run create-admin`).
 */
export const SESSION_COOKIE = 'fin_session';

const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

const loginInput = z.object({
  email: z.string({ error: 'Informe o e-mail.' }).trim().min(1, 'Informe o e-mail.').max(200),
  password: z.string({ error: 'Informe a senha.' }).min(1, 'Informe a senha.').max(200),
});

export async function hasValidSession(db: DB, token: string | undefined): Promise<boolean> {
  if (!token) return false;
  return !!(await get<{ n: number }>(db, 'SELECT 1 AS n FROM admin_sessions WHERE token_hash = ? AND expires_at > ?', hashToken(token), new Date().toISOString()));
}

export function requireAdmin(db: DB): MiddlewareHandler {
  return async (c, next) => {
    if (!(await hasValidSession(db, getCookie(c, SESSION_COOKIE)))) throw new HttpError(401, 'nao_autenticado', 'Faça login para continuar.');
    await next();
  };
}

export function authRoutes(db: DB, config: Config, loginLimiter: MiddlewareHandler) {
  const app = new Hono();

  app.post('/login', loginLimiter, async (c) => {
    const { email, password } = await parseJson(c, loginInput);
    const matchesEmail = !!config.adminEmail && email.trim().toLowerCase() === config.adminEmail;
    // Sempre roda o scrypt, mesmo sem usuário, para não revelar pelo tempo de resposta.
    const ok = await verifyPassword(password, config.adminPasswordHash || (await getDummyHash()));
    if (!matchesEmail || !ok || !config.adminPasswordHash) {
      throw new HttpError(401, 'credenciais_invalidas', 'E-mail ou senha incorretos.');
    }

    const now = new Date();
    await run(db, 'DELETE FROM admin_sessions WHERE expires_at <= ?', now.toISOString());
    const token = crypto.randomBytes(32).toString('base64url');
    const maxAge = config.sessionDays * 24 * 60 * 60;
    await run(
      db,
      'INSERT INTO admin_sessions (token_hash, created_at, expires_at) VALUES (?, ?, ?)',
      hashToken(token),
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
    return c.json({ user: { email: config.adminEmail } });
  });

  app.post('/logout', async (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) await run(db, 'DELETE FROM admin_sessions WHERE token_hash = ?', hashToken(token));
    deleteCookie(c, SESSION_COOKIE, { path: '/', secure: config.isProduction, httpOnly: true, sameSite: 'Lax' });
    return c.json({ ok: true });
  });

  app.get('/me', requireAdmin(db), (c) => c.json({ user: { email: config.adminEmail } }));

  return app;
}
