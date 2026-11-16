import path from 'node:path';
import { fileURLToPath } from 'node:url';

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Em `dist/src/` o diretório-raiz da API fica dois níveis acima.
const API_ROOT = path.basename(apiRoot) === 'dist' ? path.dirname(apiRoot) : apiRoot;

export interface Config {
  port: number;
  dbPath: string;
  webOrigin: string;
  paymentLink: string;
  whatsappNumber: string;
  isProduction: boolean;
  /** Confia em X-Forwarded-For para identificar o IP (só atrás de proxy reverso). */
  trustProxy: boolean;
  /** Limite de minutos de atendimento por cliente/mês a partir do qual o preço não se paga. */
  minutesLimit: number;
  sessionDays: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.PORT) || 8787,
    dbPath: env.DATABASE_PATH || path.join(API_ROOT, 'data', 'plantabem.db'),
    webOrigin: (env.WEB_ORIGIN ?? 'http://localhost:5173').trim(),
    paymentLink: (env.PAYMENT_LINK ?? '').trim(),
    whatsappNumber: (env.WHATSAPP_NUMBER ?? '').replace(/\D/g, ''),
    isProduction: env.NODE_ENV === 'production',
    trustProxy: env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true',
    minutesLimit: Number(env.MINUTES_LIMIT) || 30,
    sessionDays: Number(env.SESSION_DAYS) || 14,
  };
}
