import type { Config } from '../config.ts';
import { ClaudeAssistant, NoopAssistant, type Assistant } from './assistant.ts';
import { DisabledGoogleAuth, GoogleIdTokenService, type GoogleAuthService } from './google.ts';
import { NoopPaymentService, RedirectPaymentService, type PaymentService } from './payment.ts';
import { NoWeather, OpenMeteoWeather, type WeatherService } from './weather.ts';
import { CloudApiWhatsAppService, NoopWhatsAppService, type WhatsAppService } from './whatsapp.ts';

export interface Services {
  whatsapp: WhatsAppService;
  payment: PaymentService;
  assistant: Assistant;
  google: GoogleAuthService;
  /** Previsão do tempo; ausente = a semana sai sem o clima. */
  weather?: WeatherService;
}

/** Usa as integrações reais quando as variáveis existem; senão, as "noop". */
export function createServices(config: Config): Services {
  const wa = config.whatsapp;
  const fin = config.financeiro;
  return {
    whatsapp:
      wa.token && wa.phoneNumberId
        ? new CloudApiWhatsAppService({ token: wa.token, phoneNumberId: wa.phoneNumberId, graphVersion: wa.graphVersion })
        : new NoopWhatsAppService(),
    payment:
      fin.checkoutUrl && fin.linkSecret
        ? new RedirectPaymentService(fin.checkoutUrl, fin.linkSecret, fin.internalApiKey)
        : new NoopPaymentService(config.paymentLink),
    assistant: config.anthropicApiKey ? new ClaudeAssistant({ apiKey: config.anthropicApiKey, model: config.anthropicModel || undefined }) : new NoopAssistant(),
    google: config.googleClientId ? new GoogleIdTokenService(config.googleClientId) : new DisabledGoogleAuth(),
    weather: config.weather.enabled ? new OpenMeteoWeather({ apiKey: config.weather.apiKey }) : new NoWeather(),
  };
}

