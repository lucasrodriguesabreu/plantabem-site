import type { Context, MiddlewareHandler } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';
import { HttpError } from './errors.ts';

export interface RateLimitOptions {
  /** Máximo de requisições por janela. */
  max: number;
  windowMs: number;
  trustProxy: boolean;
  message?: string;
}

export function clientIp(c: Context, trustProxy: boolean): string {
  if (trustProxy) {
    const fwd = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
    if (fwd) return fwd;
  }
  try {
    return getConnInfo(c).remote.address ?? 'desconhecido';
  } catch {
    return 'desconhecido'; // ex.: app.request() nos testes, sem socket
  }
}

/**
 * Limite simples por IP, em memória (janela fixa). Suficiente para um único
 * processo; se um dia rodar com várias instâncias, troque por algo compartilhado.
 */
export function rateLimit(opts: RateLimitOptions): MiddlewareHandler {
  const hits = new Map<string, { count: number; resetAt: number }>();
  let lastSweep = Date.now();

  return async (c, next) => {
    const now = Date.now();
    if (now - lastSweep > opts.windowMs) {
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
      lastSweep = now;
    }
    const key = clientIp(c, opts.trustProxy);
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + opts.windowMs };
      hits.set(key, entry);
    }
    entry.count++;
    if (entry.count > opts.max) {
      c.header('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      throw new HttpError(429, 'muitas_tentativas', opts.message ?? 'Muitas tentativas. Aguarde alguns minutos e tente de novo.');
    }
    await next();
  };
}
