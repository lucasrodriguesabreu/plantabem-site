import crypto from 'node:crypto';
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
  /** Onde ficam as fotos recebidas pelo WhatsApp (`<mediaDir>/<contato>/<id>.jpg`). */
  mediaDir: string;
  /** Endereço público do site, usado nos links enviados pelo WhatsApp (ex.: política de privacidade). */
  siteUrl: string;
  whatsapp: {
    /** Token de acesso da Cloud API (usuário do sistema no Business Manager). */
    token: string;
    phoneNumberId: string;
    /** Segredo do app na Meta: valida o X-Hub-Signature-256 do webhook. */
    appSecret: string;
    /** Texto livre combinado com a Meta na verificação do webhook. */
    verifyToken: string;
    graphVersion: string;
  };
  anthropicApiKey: string;
  /** Modelo da IA (ANTHROPIC_MODEL). Vazio = o padrão do código, o mais barato. */
  anthropicModel: string;
  /** Client id OAuth do Google (tipo "Aplicativo da Web"). Vazio = sem botão do Google. */
  googleClientId: string;
  /** Pasta do site construído (web/dist). Preenchida, a API também serve o site. */
  staticDir: string;
  /** Assina o comprovante do Google entre a conferência do token e o envio do cadastro. */
  signupTicketSecret: string;
  /** Cotação usada para mostrar o custo da IA em reais nas métricas. */
  usdBrl: number;
  /**
   * Modelo aprovado na Meta (categoria "autenticação") para o código de acesso
   * da área do cliente. Vazio = manda texto comum, que só chega dentro da janela de 24 h.
   */
  loginTemplate: string;
  /**
   * Modelo aprovado na Meta (categoria "utilidade") do aviso semanal, com {{1}} = nome
   * e {{2}} = resumo da semana. Sem a variável, `aviso_semanal`; `off` = só avisa quem falou nas últimas 24 h.
   */
  noticeTemplate: string;
  /**
   * Modelo aprovado na Meta (categoria "utilidade") do lembrete do dia, com {{1}} = nome e
   * {{2}} = o que fazer hoje. Sem a variável, `lembrete_do_dia`; `off` = só lembra quem falou nas últimas 24 h.
   */
  dayAlertTemplate: string;
  /**
   * Modelo aprovado na Meta (categoria "utilidade") do lembrete de rega, com {{1}} = nome e {{2}} = planta,
   * e dois botões de resposta rápida ("Já reguei" e "Me lembra mais tarde"). Sem a variável,
   * `lembrete_de_rega`; `off` = só lembra quem falou nas últimas 24 h.
   */
  waterAlertTemplate: string;
  /** Só desenvolvimento: escreve o código de acesso no log quando o WhatsApp está desligado. */
  devLoginCodes: boolean;
  /**
   * Previsão do tempo (Open-Meteo) para montar a semana. `WEATHER=off` desliga.
   * O endereço gratuito é para uso não comercial; com `OPEN_METEO_API_KEY` usa o plano pago.
   */
  weather: { enabled: boolean; apiKey: string };
  /**
   * Formulário de cadastro do site (/cadastro). Desligado por padrão durante o teste:
   * com o WhatsApp configurado, /cadastro só leva ao WhatsApp. `SIGNUP_FORM=on` liga de novo.
   */
  signupForm: boolean;
  /**
   * App isolado (subdomínio `financeiro.plantabem.com.br`) que fala com a API do
   * Mercado Pago — as credenciais do Mercado Pago nunca entram nesta API. Aqui só
   * ficam os dois segredos que ligam os dois apps.
   */
  financeiro: {
    /** Base do app de pagamento, ex.: https://financeiro.plantabem.com.br. Vazio = sem checkout online. */
    checkoutUrl: string;
    /** Assina o "ticket" do link de checkout (compartilhado com o app financeiro). */
    linkSecret: string;
    /** Confere a chamada de volta do app financeiro ao confirmar um pagamento (header x-internal-key). */
    internalApiKey: string;
  };
}

/**
 * Nomes dos modelos de "utilidade" aprovados na Meta. Valem quando a variável não foi preenchida:
 * sem modelo, quem não falou com a Plantabem nas últimas 24 h ficava sem aviso nenhum, em silêncio.
 */
export const DEFAULT_TEMPLATES = { notice: 'aviso_semanal', dayAlert: 'lembrete_do_dia', water: 'lembrete_de_rega' } as const;

/** Variável vazia ou ausente = nome padrão; `off` (ou `0`, `false`) = sem modelo. */
export function templateName(value: string | undefined, fallback: string): string {
  const v = (value ?? '').trim();
  if (!v) return fallback;
  return /^(off|0|false|nao|não)$/i.test(v) ? '' : v;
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
    mediaDir: env.MEDIA_DIR || path.join(API_ROOT, 'data', 'media'),
    siteUrl: (env.SITE_URL || env.WEB_ORIGIN || 'https://plantabem.com.br').trim().replace(/\/+$/, ''),
    whatsapp: {
      token: (env.WHATSAPP_TOKEN ?? '').trim(),
      phoneNumberId: (env.WHATSAPP_PHONE_NUMBER_ID ?? '').trim(),
      appSecret: (env.WHATSAPP_APP_SECRET ?? '').trim(),
      verifyToken: (env.WHATSAPP_VERIFY_TOKEN ?? '').trim(),
      graphVersion: (env.WHATSAPP_GRAPH_VERSION ?? 'v23.0').trim(),
    },
    anthropicApiKey: (env.ANTHROPIC_API_KEY ?? '').trim(),
    anthropicModel: (env.ANTHROPIC_MODEL ?? '').trim(),
    googleClientId: (env.GOOGLE_CLIENT_ID ?? '').trim(),
    staticDir: (env.STATIC_DIR ?? '').trim(),
    // Sem a variável, um segredo novo a cada início: comprovantes em aberto deixam de valer ao reiniciar.
    signupTicketSecret: (env.SIGNUP_TICKET_SECRET ?? '').trim() || crypto.randomBytes(32).toString('hex'),
    usdBrl: Number(env.USD_BRL) || 5.5,
    loginTemplate: (env.WHATSAPP_LOGIN_TEMPLATE ?? '').trim(),
    noticeTemplate: templateName(env.WHATSAPP_NOTICE_TEMPLATE, DEFAULT_TEMPLATES.notice),
    dayAlertTemplate: templateName(env.WHATSAPP_DAY_ALERT_TEMPLATE, DEFAULT_TEMPLATES.dayAlert),
    waterAlertTemplate: templateName(env.WHATSAPP_WATER_TEMPLATE, DEFAULT_TEMPLATES.water),
    devLoginCodes: env.DEV_LOGIN_CODES === '1',
    weather: { enabled: env.WEATHER !== 'off', apiKey: (env.OPEN_METEO_API_KEY ?? '').trim() },
    signupForm: env.SIGNUP_FORM === 'on',
    financeiro: {
      checkoutUrl: (env.FINANCEIRO_URL ?? '').trim().replace(/\/+$/, ''),
      linkSecret: (env.CHECKOUT_LINK_SECRET ?? '').trim(),
      internalApiKey: (env.INTERNAL_API_KEY ?? '').trim(),
    },
  };
}
