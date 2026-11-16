import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import type { Config } from './config.ts';
import type { DB } from './db.ts';
import { HttpError, errorBody, onError } from './lib/errors.ts';
import { rateLimit } from './lib/rateLimit.ts';
import { authRoutes, requireStaff } from './routes/auth.ts';
import { customerRoutes } from './routes/customers.ts';
import { metricsRoutes } from './routes/metrics.ts';
import { publicRoutes } from './routes/public.ts';
import { recordRoutes } from './routes/records.ts';
import { createServices, type Services } from './services/index.ts';
import type { AppEnv, Deps } from './types.ts';

export interface AppOptions {
  db: DB;
  config: Config;
  services?: Services;
  /** Limites por IP em janela de 15 min (ajustáveis nos testes). */
  limits?: { signup?: number; login?: number; windowMs?: number };
}

export function createApp(opts: AppOptions) {
  const deps: Deps = { db: opts.db, config: opts.config, services: opts.services ?? createServices(opts.config) };
  const { config } = deps;
  const windowMs = opts.limits?.windowMs ?? 15 * 60 * 1000;

  const app = new Hono<AppEnv>();
  app.onError(onError);
  app.notFound((c) => c.json(errorBody('rota_nao_encontrada', 'Rota não encontrada.'), 404));

  app.use('*', secureHeaders());
  if (config.webOrigin) {
    app.use(
      '/api/*',
      cors({
        origin: config.webOrigin,
        credentials: true,
        allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
        allowHeaders: ['Content-Type'],
        maxAge: 600,
      }),
    );
  }
  app.use(
    '/api/*',
    bodyLimit({
      maxSize: 64 * 1024,
      onError: () => {
        throw new HttpError(413, 'corpo_muito_grande', 'Os dados enviados são grandes demais.');
      },
    }),
  );

  const signupLimiter = rateLimit({
    max: opts.limits?.signup ?? 10,
    windowMs,
    trustProxy: config.trustProxy,
    message: 'Muitos cadastros a partir desta conexão. Tente de novo em alguns minutos.',
  });
  const loginLimiter = rateLimit({
    max: opts.limits?.login ?? 10,
    windowMs,
    trustProxy: config.trustProxy,
    message: 'Muitas tentativas de login. Aguarde alguns minutos e tente de novo.',
  });

  const staff = requireStaff(deps.db);

  app.route('/api', publicRoutes(deps, signupLimiter));
  app.route('/api/auth', authRoutes(deps, loginLimiter));

  // Tudo abaixo exige sessão da equipe.
  app.use('/api/customers/*', staff);
  app.use('/api/customers', staff);
  app.use('/api/plants/*', staff);
  app.use('/api/reminders/*', staff);
  app.use('/api/reminders', staff);
  app.use('/api/interactions/*', staff);
  app.use('/api/metrics', staff);
  app.use('/api/metrics/*', staff);

  app.route('/api/customers', customerRoutes(deps));
  app.route('/api/metrics', metricsRoutes(deps));
  app.route('/api', recordRoutes(deps));

  return app;
}
