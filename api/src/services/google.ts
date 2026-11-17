import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';

/**
 * Cadastro com o Google (Google Identity Services).
 *
 * O site mostra o botão oficial do Google; o Google devolve um ID token (JWT)
 * que a API confere aqui: assinatura, emissor, validade e se foi emitido para o
 * nosso client id (`GOOGLE_CLIENT_ID`). Não há login de cliente: o Google só
 * preenche nome e e-mail confirmados e fica ligado ao cadastro (`google_sub`).
 */

export interface GoogleIdentity {
  /** Id estável da conta Google. */
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
}

export interface GoogleAuthService {
  readonly configured: boolean;
  verify(credential: string): Promise<GoogleIdentity>;
}

export class GoogleAuthError extends Error {}

export class GoogleIdTokenService implements GoogleAuthService {
  readonly configured = true;
  private client: OAuth2Client;
  private clientId: string;

  constructor(clientId: string) {
    this.clientId = clientId;
    this.client = new OAuth2Client(clientId);
  }

  async verify(credential: string): Promise<GoogleIdentity> {
    let payload;
    try {
      const ticket = await this.client.verifyIdToken({ idToken: credential, audience: this.clientId });
      payload = ticket.getPayload();
    } catch {
      throw new GoogleAuthError('Token do Google inválido ou expirado.');
    }
    if (!payload?.sub || !payload.email) throw new GoogleAuthError('O Google não devolveu o e-mail da conta.');
    return {
      sub: payload.sub,
      email: payload.email.toLowerCase(),
      emailVerified: payload.email_verified === true,
      name: payload.name ?? null,
      picture: payload.picture ?? null,
    };
  }
}

/** Sem `GOOGLE_CLIENT_ID`: o site esconde o botão e a API recusa. */
export class DisabledGoogleAuth implements GoogleAuthService {
  readonly configured = false;
  async verify(): Promise<GoogleIdentity> {
    throw new GoogleAuthError('Cadastro com o Google não está configurado.');
  }
}

/**
 * Comprovante assinado pela API depois de conferir o token do Google. O ID token
 * vale só 1 h; o comprovante vale 6 h, para o cliente terminar o cadastro com calma.
 */
const TICKET_TTL_MS = 6 * 60 * 60 * 1000;

type TicketBody = Pick<GoogleIdentity, 'sub' | 'email' | 'name'> & { exp: number };

export function signGoogleTicket(secret: string, id: GoogleIdentity, now = Date.now()): string {
  const body: TicketBody = { sub: id.sub, email: id.email, name: id.name, exp: now + TICKET_TTL_MS };
  const data = Buffer.from(JSON.stringify(body)).toString('base64url');
  const mac = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${mac}`;
}

export function readGoogleTicket(secret: string, ticket: string, now = Date.now()): TicketBody | null {
  const [data, mac] = ticket.split('.');
  if (!data || !mac) return null;
  const expected = crypto.createHmac('sha256', secret).update(data).digest();
  const given = Buffer.from(mac, 'base64url');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const body = JSON.parse(Buffer.from(data, 'base64url').toString()) as TicketBody;
    return typeof body.exp === 'number' && body.exp > now && body.sub && body.email ? body : null;
  } catch {
    return null;
  }
}
