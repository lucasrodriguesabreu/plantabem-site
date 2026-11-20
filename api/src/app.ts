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
import { internalAuth, internalRoutes } from './routes/internal.ts';
import { metricsRoutes } from './routes/metrics.ts';
import { publicRoutes } from './routes/public.ts';
import { conversationRoutes } from './routes/conversations.ts';
import { recordRoutes } from './routes/records.ts';
import { meRoutes } from './routes/me.ts';
import { WEBHOOK_MAX_BYTES, whatsappWebhookRoutes } from './routes/whatsapp.ts';
import { MAX_MEDIA_BYTES } from './lib/media.ts';
import { KeyedQueue } from './lib/queue.ts';
import { mountStaticSite } from './lib/staticSite.ts';
import { resumePending, type ConversationDeps } from './services/conversation.ts';
import { createServices, type Services } from './services/index.ts';
import type { AppEnv, Deps } from './types.ts';

export interface AppOptions {
  db: DB;
  config: Config;
  services?: Services;
  /** Limites por IP em janela de 15 min (ajustáveis nos testes). */
  limits?: { signup?: number; login?: number; windowMs?: number };
  /** Fila das conversas do WhatsApp (os testes passam a sua para esperar o processamento). */
  queue?: KeyedQueue;
}

const isWebhook = (path: string) => path.startsWith('/api/webhooks/');

export function createApp(opts: AppOptions) {
  const deps: Deps = { db: opts.db, config: opts.config, services: opts.services ?? createServices(opts.config) };
  const { config } = deps;
  const windowMs = opts.limits?.windowMs ?? 15 * 60 * 1000;
  const conversation: ConversationDeps = { ...deps, queue: opts.queue ?? new KeyedQueue() };

  const app = new Hono<AppEnv>();
  app.onError(onError);
  app.notFound((c) => c.json(errorBody('rota_nao_encontrada', 'Rota não encontrada.'), 404));

  // `same-origin-allow-popups`: o botão do Google abre um popup que precisa falar com a página.
  app.use('*', secureHeaders({ crossOriginOpenerPolicy: 'same-origin-allow-popups' }));
  // Webhooks (chamadas servidor a servidor) ficam fora do CORS e têm limite de corpo próprio.
  if (config.webOrigin) {
    const corsMw = cors({
      origin: config.webOrigin,
      credentials: true,
      allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type'],
      maxAge: 600,
    });
    app.use('/api/*', (c, next) => (isWebhook(c.req.path) ? next() : corsMw(c, next)));
  }
  const tooBig = () => {
    throw new HttpError(413, 'corpo_muito_grande', 'Os dados enviados são grandes demais.');
  };
  const apiLimit = bodyLimit({ maxSize: 64 * 1024, onError: tooBig });
  const webhookLimit = bodyLimit({ maxSize: WEBHOOK_MAX_BYTES, onError: tooBig });
  // Envio de fotos da área do cliente: até 3 fotos de 10 MB (o servidor confere cada arquivo).
  const uploadLimit = bodyLimit({ maxSize: 3 * MAX_MEDIA_BYTES + 512 * 1024, onError: tooBig });
  const isUpload = (path: string) => /^\/api\/me\/plants\/\d+\/diagnose$/.test(path);
  app.use('/api/*', (c, next) =>
    isWebhook(c.req.path) ? webhookLimit(c, next) : isUpload(c.req.path) ? uploadLimit(c, next) : apiLimit(c, next),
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
  // Área do cliente: login por código no WhatsApp (ou Google) e sessão própria.
  const customerLoginLimiter = rateLimit({
    max: opts.limits?.login ?? 20,
    windowMs,
    trustProxy: config.trustProxy,
    message: 'Muitas tentativas de entrar. Aguarde alguns minutos e tente de novo.',
  });
  app.route('/api/me', meRoutes(deps, customerLoginLimiter));
  // Autenticado pela assinatura da Meta, não pela sessão da equipe.
  app.route('/api/webhooks/whatsapp', whatsappWebhookRoutes(conversation));
  // Chamada de servidor a servidor do app financeiro (confirma pagamento); autenticado por x-internal-key.
  app.use('/api/internal/*', internalAuth(config));
  app.route('/api/internal', internalRoutes(conversation));

  // Tudo abaixo exige sessão da equipe.
  app.use('/api/customers/*', staff);
  app.use('/api/customers', staff);
  app.use('/api/plants/*', staff);
  app.use('/api/reminders/*', staff);
  app.use('/api/reminders', staff);
  app.use('/api/interactions/*', staff);
  app.use('/api/metrics', staff);
  app.use('/api/metrics/*', staff);
  app.use('/api/whatsapp/*', staff);

  app.route('/api/customers', customerRoutes(deps));
  app.route('/api/metrics', metricsRoutes(deps));
  app.route('/api', recordRoutes(deps));
  app.route('/api/whatsapp', conversationRoutes(conversation));

  if (config.staticDir) mountStaticSite(app, config.staticDir);

  resumePending(conversation);
  return app;
}
