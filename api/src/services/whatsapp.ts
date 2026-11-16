/**
 * Ponto de extensão do WhatsApp.
 *
 * Hoje NÃO há integração: o número ainda não foi comprado. A implementação
 * `NoopWhatsAppService` só registra no log o que seria enviado.
 *
 * Quando o número existir, crie uma classe que implemente `WhatsAppService`
 * (ex.: WhatsApp Cloud API da Meta ou um provedor como Z-API/Twilio), lendo o
 * token de uma variável de ambiente (nunca do repositório), e troque a
 * instância em `createServices()` (src/services/index.ts). Webhooks de
 * mensagens recebidas entrariam como uma rota nova em src/routes/.
 */
export interface WhatsAppService {
  /** Envia uma mensagem de texto. `to` = só dígitos, com DDD (sem +55). */
  sendText(to: string, text: string): Promise<void>;
}

export function maskPhone(digits: string): string {
  return digits.length > 4 ? `${'*'.repeat(digits.length - 4)}${digits.slice(-4)}` : '****';
}

export class NoopWhatsAppService implements WhatsAppService {
  async sendText(to: string, text: string): Promise<void> {
    // Não registra o texto inteiro para não espalhar dados pessoais nos logs.
    console.info(`[whatsapp:noop] mensagem para ${maskPhone(to)} (${text.length} caracteres) — integração pendente`);
  }
}
