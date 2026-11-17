import type { Config } from '../config.ts';
import { ClaudeAssistant, NoopAssistant, type Assistant } from './assistant.ts';
import { NoopPaymentService, type PaymentService } from './payment.ts';
import { CloudApiWhatsAppService, NoopWhatsAppService, type WhatsAppService } from './whatsapp.ts';

export interface Services {
  whatsapp: WhatsAppService;
  payment: PaymentService;
  assistant: Assistant;
}

/** Usa as integrações reais quando as variáveis existem; senão, as "noop". */
export function createServices(config: Config): Services {
  const wa = config.whatsapp;
  return {
    whatsapp:
      wa.token && wa.phoneNumberId
        ? new CloudApiWhatsAppService({ token: wa.token, phoneNumberId: wa.phoneNumberId, graphVersion: wa.graphVersion })
        : new NoopWhatsAppService(),
    payment: new NoopPaymentService(config.paymentLink),
    assistant: config.anthropicApiKey ? new ClaudeAssistant({ apiKey: config.anthropicApiKey }) : new NoopAssistant(),
  };
}
