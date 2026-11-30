import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import type { Config } from './config.ts';
import type { DB } from './db.ts';
import { errorBody, HttpError, onError } from './lib/errors.ts';
import { rateLimit } from './lib/rateLimit.ts';
import { authRoutes } from './routes/auth.ts';
import { checkoutRoutes } from './routes/checkout.ts';
import { internalRoutes } from './routes/internal.ts';
import { paymentsRoutes } from './routes/payments.ts';
import { webhookRoutes } from './routes/webhook.ts';
import { MercadoPagoClient } from './services/mercadopago.ts';

export interface AppOptions {
  db: DB;
  config: Config;
  /** Limites por IP em janela de 15 min (ajustáveis nos testes). */
  limits?: { login?: number; windowMs?: number };
}

const isWebhook = (path: string) => path.startsWith('/api/webhooks/');

export function createApp({ db, config, limits }: AppOptions) {
  const mp = new MercadoPagoClient({ accessToken: config.mercadoPago.accessToken, webhookSecret: config.mercadoPago.webhookSecret });
  const windowMs = limits?.windowMs ?? 15 * 60 * 1000;

  const app = new Hono();
  app.onError(onError);
  app.notFound((c) => c.json(errorBody('rota_nao_encontrada', 'Rota não encontrada.'), 404));

  app.use('*', secureHeaders());
  // App de uma origem só (não serve nenhum front separado): sem CORS, tudo same-origin.
  const tooBig = () => {
    throw new HttpError(413, 'corpo_muito_grande', 'Os dados enviados são grandes demais.');
  };
  const apiLimit = bodyLimit({ maxSize: 64 * 1024, onError: tooBig });
  const webhookLimit = bodyLimit({ maxSize: 256 * 1024, onError: tooBig });
  app.use('/api/*', (c, next) => (isWebhook(c.req.path) ? webhookLimit(c, next) : apiLimit(c, next)));

  const loginLimiter = rateLimit({
    max: limits?.login ?? 10,
    windowMs,
    trustProxy: config.trustProxy,
    message: 'Muitas tentativas de login. Aguarde alguns minutos e tente de novo.',
  });

  // Autenticado pela assinatura do Mercado Pago, não pela sessão do admin.
  app.route('/', webhookRoutes({ db, config, mp }));
  app.route('/', checkoutRoutes({ db, config, mp }));
  // Chamado pela API principal, autenticado por x-internal-key.
  app.route('/', internalRoutes({ db, config, mp }));
  app.route('/api/auth', authRoutes(db, config, loginLimiter));
  app.route('/', paymentsRoutes({ db, config, mp }));

  app.get('/', (c) => c.redirect('/entrar'));

  return app;
}
