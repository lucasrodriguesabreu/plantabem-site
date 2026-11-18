export interface Config {
  port: number;
  mysql: {
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
  };
  isProduction: boolean;
  /** Confia em X-Forwarded-For para identificar o IP (só atrás de proxy reverso). */
  trustProxy: boolean;
  sessionDays: number;
  /** Endereço público deste app (usado no notification_url mandado ao Mercado Pago). */
  selfUrl: string;
  /** Endereço público do site principal (para onde o cliente volta depois de pagar). */
  siteUrl: string;
  mercadoPago: {
    publicKey: string;
    accessToken: string;
    webhookSecret: string;
  };
  /** Confere o ticket de checkout assinado pela API principal (tem que ser igual lá e aqui). */
  checkoutLinkSecret: string;
  apiUrl: string;
  /** Autentica a chamada deste app de volta para a API quando um pagamento é aprovado. */
  internalApiKey: string;
  adminEmail: string;
  adminPasswordHash: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.PORT) || 8788,
    mysql: {
      host: (env.DB_HOST ?? '').trim(),
      port: Number(env.DB_PORT) || 3306,
      database: (env.DB_NAME ?? '').trim(),
      user: (env.DB_USER ?? '').trim(),
      password: env.DB_PASSWORD ?? '',
    },
    isProduction: env.NODE_ENV === 'production',
    trustProxy: env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true',
    sessionDays: Number(env.SESSION_DAYS) || 7,
    selfUrl: (env.SELF_URL ?? '').trim().replace(/\/+$/, ''),
    siteUrl: (env.SITE_URL ?? 'https://plantabem.com.br').trim().replace(/\/+$/, ''),
    mercadoPago: {
      publicKey: (env.MP_PUBLIC_KEY ?? '').trim(),
      accessToken: (env.MP_ACCESS_TOKEN ?? '').trim(),
      webhookSecret: (env.MP_WEBHOOK_SECRET ?? '').trim(),
    },
    checkoutLinkSecret: (env.CHECKOUT_LINK_SECRET ?? '').trim(),
    apiUrl: (env.API_URL ?? '').trim().replace(/\/+$/, ''),
    internalApiKey: (env.INTERNAL_API_KEY ?? '').trim(),
    adminEmail: (env.ADMIN_EMAIL ?? '').trim().toLowerCase(),
    adminPasswordHash: (env.ADMIN_PASSWORD_HASH ?? '').trim(),
  };
}

