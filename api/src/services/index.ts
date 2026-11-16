import type { Config } from '../config.ts';
import { NoopPaymentService, type PaymentService } from './payment.ts';
import { NoopWhatsAppService, type WhatsAppService } from './whatsapp.ts';

export interface Services {
  whatsapp: WhatsAppService;
  payment: PaymentService;
}

/** Troque aqui as implementações "noop" pelas reais quando as integrações existirem. */
export function createServices(config: Config): Services {
  return {
    whatsapp: new NoopWhatsAppService(),
    payment: new NoopPaymentService(config.paymentLink),
  };
}
