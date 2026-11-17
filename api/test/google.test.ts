import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { get, openDb, type DB } from '../src/db.ts';
import { NoopAssistant } from '../src/services/assistant.ts';
import {
  GoogleAuthError,
  readGoogleTicket,
  signGoogleTicket,
  type GoogleAuthService,
  type GoogleIdentity,
} from '../src/services/google.ts';
import { NoopWhatsAppService } from '../src/services/whatsapp.ts';

const SECRET = 'segredo-de-teste';

/** Google falso: aceita só os tokens que o teste cadastrou. */
class FakeGoogle implements GoogleAuthService {
  readonly configured = true;
  tokens = new Map<string, GoogleIdentity>();
  async verify(credential: string) {
    const id = this.tokens.get(credential);
    if (!id) throw new GoogleAuthError('inválido');
    return id;
  }
}

const MARIA: GoogleIdentity = { sub: 'g-123', email: 'maria@gmail.com', emailVerified: true, name: 'Maria Souza', picture: null };

function setup() {
  const db = openDb(':memory:');
  const google = new FakeGoogle();
  google.tokens.set('token-maria', MARIA);
  google.tokens.set('token-nao-confirmado', { ...MARIA, sub: 'g-999', emailVerified: false });
  const config = { ...loadConfig({}), dbPath: ':memory:', googleClientId: 'cliente.apps.googleusercontent.com', signupTicketSecret: SECRET };
  const app = createApp({
    db,
    config,
    services: {
      whatsapp: new NoopWhatsAppService({ quiet: true }),
      payment: { createCheckout: async () => ({ url: '' }) },
      assistant: new NoopAssistant(),
      google,
    },
  });
  return { db, app };
}

async function post(app: ReturnType<typeof setup>['app'], path: string, body: unknown) {
  const res = await app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as any };
}

const signup = (extra: Record<string, unknown> = {}) => ({
  name: 'Maria Souza',
  whatsapp: '(11) 98765-4321',
  email: null,
  city: 'São Paulo',
  lgpdConsent: true,
  plan: 'vaso',
  cycle: 'mensal',
  noticeDay: 'seg',
  plants: [{ nickname: 'Costela', light: 'meia_sombra', potType: 'plástico', environment: 'dentro' }],
  ...extra,
});

describe('cadastro com o Google', () => {
  let app: ReturnType<typeof setup>['app'];
  let db: DB;
  beforeEach(() => ({ app, db } = setup()));

  test('o site recebe o client id em /api/config', async () => {
    const res = await app.request('/api/config');
    assert.equal(((await res.json()) as any).googleClientId, 'cliente.apps.googleusercontent.com');
  });

  test('token válido devolve nome, e-mail e comprovante; o cadastro grava o e-mail confirmado', async () => {
    const g = await post(app, '/api/signup/google', { credential: 'token-maria' });
    assert.equal(g.status, 200);
    assert.equal(g.json.name, 'Maria Souza');
    assert.equal(g.json.email, 'maria@gmail.com');
    assert.ok(readGoogleTicket(SECRET, g.json.ticket));

    // Mesmo que o formulário mande outro e-mail, vale o da conta Google.
    const s = await post(app, '/api/signup', signup({ email: 'outro@exemplo.com', googleTicket: g.json.ticket }));
    assert.equal(s.status, 201, JSON.stringify(s.json));
    const row = get<{ email: string; sub: string; verified: string | null }>(
      db,
      'SELECT email, google_sub AS sub, email_verified_at AS verified FROM customers',
    )!;
    assert.equal(row.email, 'maria@gmail.com');
    assert.equal(row.sub, 'g-123');
    assert.ok(row.verified);

    // A mesma conta Google não abre um segundo cadastro.
    const again = await post(app, '/api/signup/google', { credential: 'token-maria' });
    assert.equal(again.status, 409);
    assert.equal(again.json.error.code, 'google_ja_cadastrado');
  });

  test('token inválido, e-mail não confirmado e comprovante adulterado ou vencido são recusados', async () => {
    assert.equal((await post(app, '/api/signup/google', { credential: 'token-falso-123' })).status, 401);
    const nc = await post(app, '/api/signup/google', { credential: 'token-nao-confirmado' });
    assert.equal(nc.status, 400);
    assert.equal(nc.json.error.code, 'google_email_nao_confirmado');

    const ticket = signGoogleTicket(SECRET, MARIA);
    const forged = ticket.replace(/^[^.]+/, Buffer.from(JSON.stringify({ sub: 'x', email: 'x@x.com', exp: Date.now() + 1e6 })).toString('base64url'));
    const bad = await post(app, '/api/signup', signup({ googleTicket: forged }));
    assert.equal(bad.status, 400);
    assert.equal(bad.json.error.code, 'google_expirado');

    const old = signGoogleTicket(SECRET, MARIA, Date.now() - 7 * 60 * 60 * 1000);
    assert.equal((await post(app, '/api/signup', signup({ googleTicket: old }))).status, 400);
    assert.equal(get<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM customers')!.n, 0);
  });

  test('o cadastro só com e-mail continua funcionando', async () => {
    const s = await post(app, '/api/signup', signup({ email: 'maria@exemplo.com' }));
    assert.equal(s.status, 201);
    const row = get<{ email: string; sub: string | null }>(db, 'SELECT email, google_sub AS sub FROM customers')!;
    assert.equal(row.email, 'maria@exemplo.com');
    assert.equal(row.sub, null);
  });
});
