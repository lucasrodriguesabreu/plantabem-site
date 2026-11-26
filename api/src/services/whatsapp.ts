/**
 * Integração com o WhatsApp (Cloud API oficial da Meta).
 *
 * - `CloudApiWhatsAppService` fala com a Graph API usando o token e o phone
 *   number id (variáveis `WHATSAPP_TOKEN` e `WHATSAPP_PHONE_NUMBER_ID`).
 * - `NoopWhatsAppService` é usado em desenvolvimento e nos testes: não envia
 *   nada, só registra no log e guarda em memória o que teria sido enviado.
 *
 * As mensagens recebidas chegam pelo webhook (`src/routes/whatsapp.ts`).
 * `to` é sempre o número completo, só dígitos, com DDI (o `wa_id` da Meta).
 */

import { MAX_MEDIA_BYTES } from '../lib/media.ts';

export interface WaButton {
  /** Volta no webhook como `interactive.button_reply.id`. */
  id: string;
  /** Até 20 caracteres (limite da Meta). */
  title: string;
}

export interface SendResult {
  /** `wamid` devolvido pela Meta (nulo no noop). */
  id: string | null;
}

export interface WhatsAppService {
  sendText(to: string, text: string): Promise<SendResult>;
  /** Até 3 botões de resposta rápida (consentimento LGPD, confirmações). */
  sendButtons(to: string, text: string, buttons: WaButton[]): Promise<SendResult>;
  /** Modelo aprovado pela Meta: o único jeito de escrever fora da janela de 24 h. */
  sendTemplate(to: string, name: string, params: string[], language?: string): Promise<SendResult>;
  /**
   * Modelo de "autenticação" da Meta: o código vai no texto e no botão "Copiar código"
   * (a Meta exige os dois parâmetros; sem o do botão, o envio é recusado).
   */
  sendAuthCode(to: string, name: string, code: string, language?: string): Promise<SendResult>;
  markRead(waMessageId: string): Promise<void>;
  downloadMedia(mediaId: string): Promise<{ bytes: Uint8Array; mimeType: string }>;
}

export function maskPhone(digits: string): string {
  return digits.length > 4 ? `${'*'.repeat(digits.length - 4)}${digits.slice(-4)}` : '****';
}

/** Número brasileiro sem DDI (10–11 dígitos) ganha o 55; o resto passa como veio. */
export function toWaNumber(digits: string): string {
  const d = digits.replace(/\D/g, '');
  return d.length === 10 || d.length === 11 ? `55${d}` : d;
}

export type SentMessage =
  | { kind: 'text'; to: string; text: string }
  | { kind: 'buttons'; to: string; text: string; buttons: WaButton[] }
  | { kind: 'template'; to: string; name: string; params: string[] }
  | { kind: 'auth'; to: string; name: string; code: string };

export class NoopWhatsAppService implements WhatsAppService {
  /** O que teria sido enviado, em ordem (para os testes conferirem). */
  readonly sent: SentMessage[] = [];
  readonly read: string[] = [];
  /** Mídias que `downloadMedia` devolve, por id (os testes preenchem). */
  readonly media = new Map<string, { bytes: Uint8Array; mimeType: string }>();
  private quiet: boolean;

  constructor(opts: { quiet?: boolean } = {}) {
    this.quiet = opts.quiet ?? false;
  }

  private log(msg: string) {
    // Não registra o texto inteiro para não espalhar dados pessoais nos logs.
    if (!this.quiet) console.info(`[whatsapp:noop] ${msg} — integração desligada`);
  }

  async sendText(to: string, text: string): Promise<SendResult> {
    this.sent.push({ kind: 'text', to, text });
    this.log(`texto para ${maskPhone(to)} (${text.length} caracteres)`);
    return { id: null };
  }

  async sendButtons(to: string, text: string, buttons: WaButton[]): Promise<SendResult> {
    this.sent.push({ kind: 'buttons', to, text, buttons });
    this.log(`botões para ${maskPhone(to)} (${buttons.length})`);
    return { id: null };
  }

  async sendTemplate(to: string, name: string, params: string[]): Promise<SendResult> {
    this.sent.push({ kind: 'template', to, name, params });
    this.log(`modelo "${name}" para ${maskPhone(to)}`);
    return { id: null };
  }

  async sendAuthCode(to: string, name: string, code: string): Promise<SendResult> {
    this.sent.push({ kind: 'auth', to, name, code });
    this.log(`modelo de autenticação "${name}" para ${maskPhone(to)}`);
    return { id: null };
  }

  async markRead(waMessageId: string): Promise<void> {
    this.read.push(waMessageId);
  }

  async downloadMedia(mediaId: string): Promise<{ bytes: Uint8Array; mimeType: string }> {
    const m = this.media.get(mediaId);
    if (!m) throw new Error(`mídia ${mediaId} indisponível (WhatsApp desligado)`);
    return m;
  }
}

/** Mídia acima de `MAX_MEDIA_BYTES`: a conversa avisa o cliente em vez de chamar a IA. */
export class MediaTooLargeError extends Error {
  constructor() {
    super('mídia grande demais');
  }
}

export class WhatsAppApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface CloudApiOptions {
  token: string;
  phoneNumberId: string;
  graphVersion?: string;
  fetch?: typeof fetch;
}

/** Cloud API da Meta: https://developers.facebook.com/docs/whatsapp/cloud-api */
export class CloudApiWhatsAppService implements WhatsAppService {
  private token: string;
  private phoneNumberId: string;
  private base: string;
  private fetch: typeof fetch;

  constructor(opts: CloudApiOptions) {
    this.token = opts.token;
    this.phoneNumberId = opts.phoneNumberId;
    this.base = `https://graph.facebook.com/${opts.graphVersion ?? 'v23.0'}`;
    this.fetch = opts.fetch ?? fetch;
  }

  private async call(pathname: string, init: RequestInit = {}): Promise<Response> {
    const res = await this.fetch(`${this.base}/${pathname}`, {
      ...init,
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json', ...init.headers },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      let detail = '';
      try {
        const body = (await res.json()) as { error?: { message?: string; code?: number } };
        detail = body.error ? `${body.error.code ?? ''} ${body.error.message ?? ''}`.trim() : '';
      } catch {
        // corpo vazio ou não-JSON
      }
      throw new WhatsAppApiError(res.status, `Graph API ${res.status}${detail ? `: ${detail}` : ''}`);
    }
    return res;
  }

  private async send(to: string, message: Record<string, unknown>): Promise<SendResult> {
    const res = await this.call(`${this.phoneNumberId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: toWaNumber(to), ...message }),
    });
    const body = (await res.json()) as { messages?: { id: string }[] };
    return { id: body.messages?.[0]?.id ?? null };
  }

  sendText(to: string, text: string) {
    return this.send(to, { type: 'text', text: { body: text.slice(0, 4096), preview_url: true } });
  }

  sendButtons(to: string, text: string, buttons: WaButton[]) {
    return this.send(to, {
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: text.slice(0, 1024) },
        action: {
          buttons: buttons.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id, title: b.title.slice(0, 20) } })),
        },
      },
    });
  }

  sendTemplate(to: string, name: string, params: string[], language = 'pt_BR') {
    return this.send(to, {
      type: 'template',
      template: {
        name,
        language: { code: language },
        components: params.length ? [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }] : [],
      },
    });
  }

  sendAuthCode(to: string, name: string, code: string, language = 'pt_BR') {
    return this.send(to, {
      type: 'template',
      template: {
        name,
        language: { code: language },
        components: [
          { type: 'body', parameters: [{ type: 'text', text: code }] },
          { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
        ],
      },
    });
  }

  async markRead(waMessageId: string): Promise<void> {
    await this.call(`${this.phoneNumberId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ messaging_product: 'whatsapp', status: 'read', message_id: waMessageId }),
    });
  }

  async downloadMedia(mediaId: string): Promise<{ bytes: Uint8Array; mimeType: string }> {
    const meta = (await (await this.call(encodeURIComponent(mediaId))).json()) as { url?: string; mime_type?: string };
    if (!meta.url) throw new WhatsAppApiError(502, 'Graph API não devolveu a URL da mídia');
    // A URL de download também exige o token (e expira em minutos).
    const res = await this.fetch(meta.url, {
      headers: { Authorization: `Bearer ${this.token}` },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new WhatsAppApiError(res.status, `download da mídia falhou (${res.status})`);
    if (Number(res.headers.get('content-length') ?? 0) > MAX_MEDIA_BYTES) throw new MediaTooLargeError();
    return { bytes: new Uint8Array(await res.arrayBuffer()), mimeType: meta.mime_type ?? res.headers.get('content-type') ?? 'image/jpeg' };
  }
}
