import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, test } from 'node:test';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { MIGRATIONS, openDb, run, type DB } from '../src/db.ts';
import { addDays, todayISO } from '../src/lib/dates.ts';
import { hashPassword } from '../src/lib/password.ts';
import { NoopAssistant } from '../src/services/assistant.ts';
import { DisabledGoogleAuth } from '../src/services/google.ts';
import { NoopWhatsAppService } from '../src/services/whatsapp.ts';

const ORIGIN = 'http://localhost:5173';
const STAFF = { email: 'equipe@teste.local', password: 'senha-de-teste-123' };

const silentServices = {
  whatsapp: new NoopWhatsAppService({ quiet: true }),
  payment: { createCheckout: async () => ({ url: 'https://pagamento.exemplo/teste' }) },
  assistant: new NoopAssistant(),
  google: new DisabledGoogleAuth(),
};

function setup(limits?: { signup?: number; login?: number }) {
  const db = openDb(':memory:');
  const config = {
    ...loadConfig({}),
    dbPath: ':memory:',
    webOrigin: ORIGIN,
    paymentLink: 'https://pagamento.exemplo/teste',
    whatsappNumber: '11999990000',
  };
  const app = createApp({ db, config, services: silentServices, limits });
  return { db, app };
}

type App = ReturnType<typeof setup>['app'];

function validSignup(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Maria Souza',
    whatsapp: '(11) 98765-4321',
    email: 'maria@exemplo.com',
    city: 'São Paulo',
    lgpdConsent: true,
    plan: 'vaso',
    cycle: 'mensal',
    noticeDay: 'seg',
    pets: [{ species: 'gato', name: 'Mingau' }],
    plants: [
      { nickname: 'Costela', light: 'meia_sombra', potType: 'plástico', environment: 'dentro' },
      { nickname: 'Lírio', light: 'sombra', potType: 'cerâmica', environment: 'dentro', notes: 'folhas amarelando' },
    ],
    ...overrides,
  };
}

const plant = (i: number) => ({ nickname: `Planta ${i}`, light: 'sol_direto', potType: 'barro', environment: 'fora' });
const plantsN = (n: number) => Array.from({ length: n }, (_, i) => plant(i + 1));

async function req(app: App, method: string, path: string, body?: unknown, cookie?: string) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  const res = await app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await res.json()) as any;
  return { res, status: res.status, json };
}

async function createStaff(db: DB) {
  run(
    db,
    'INSERT INTO staff_users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)',
    STAFF.email,
    'Equipe Teste',
    await hashPassword(STAFF.password),
    new Date().toISOString(),
  );
}

async function login(app: App): Promise<string> {
  const { res, status } = await req(app, 'POST', '/api/auth/login', STAFF);
  assert.equal(status, 200);
  const setCookie = res.headers.get('set-cookie') ?? '';
  return setCookie.split(';')[0]!;
}

describe('rotas públicas', () => {
  let app: App;
  let db: DB;
  beforeEach(() => ({ app, db } = setup()));

  test('GET /api/health', async () => {
    const { status, json } = await req(app, 'GET', '/api/health');
    assert.equal(status, 200);
    assert.deepEqual(json, { ok: true });
  });

  test('GET /api/config devolve link de pagamento e WhatsApp', async () => {
    const { json } = await req(app, 'GET', '/api/config');
    assert.deepEqual(json, { paymentLink: 'https://pagamento.exemplo/teste', whatsappNumber: '11999990000', signupForm: false, googleClientId: '' });
  });

  test('GET /api/config devolve vazios sem variáveis de ambiente', async () => {
    const config = { ...loadConfig({}), dbPath: ':memory:' };
    const bare = createApp({ db: openDb(':memory:'), config, services: silentServices });
    const { json } = await req(bare, 'GET', '/api/config');
    assert.deepEqual(json, { paymentLink: '', whatsappNumber: '', signupForm: false, googleClientId: '' });
  });

  test('signup válido grava cliente, pets e plantas', async () => {
    const { status, json } = await req(app, 'POST', '/api/signup', validSignup());
    assert.equal(status, 201);
    assert.equal(json.status, 'aguardando_pagamento');
    assert.equal(typeof json.id, 'number');

    const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(json.id) as any;
    assert.equal(c.whatsapp, '11987654321', 'WhatsApp guardado só com dígitos');
    assert.equal(c.lgpd_consent, 1);
    assert.ok(c.lgpd_consent_at);
    assert.deepEqual([c.plan, c.cycle, c.notice_day], ['vaso', 'mensal', 'seg']);
    assert.equal(json.amountCents, 1990);
    assert.equal(json.paymentLink, 'https://pagamento.exemplo/teste');
    const plants = db.prepare('SELECT * FROM plants WHERE customer_id = ?').all(json.id) as any[];
    assert.equal(plants.length, 2);
    assert.ok(plants.every((p) => p.toxicity === 'incerta' && p.species === null));
    assert.equal((db.prepare('SELECT COUNT(*) n FROM pets').get() as any).n, 1);
  });

  test('signup aceita WhatsApp com +55', async () => {
    const { status } = await req(app, 'POST', '/api/signup', validSignup({ whatsapp: '+55 21 3456-7890' }));
    assert.equal(status, 201);
  });

  test('signup com 6 plantas no Vaso é recusado, sugere o Varanda e nada é gravado', async () => {
    const { status, json } = await req(app, 'POST', '/api/signup', validSignup({ plants: plantsN(6) }));
    assert.equal(status, 400);
    assert.equal(json.error.code, 'dados_invalidos');
    const msg = json.error.details.find((d: any) => d.field === 'plants')?.message ?? '';
    assert.match(msg, /Vaso cobre até 5 plantas/);
    assert.match(msg, /plano Varanda \(até 15\)/);
    assert.equal((db.prepare('SELECT COUNT(*) n FROM customers').get() as any).n, 0);
  });

  test('signup no limite de cada plano é aceito e grava plano, ciclo e dia do aviso', async () => {
    const cases = [
      { plan: 'vaso', n: 5, noticeDay: 'ter', whatsapp: '11911110001', price: 1990 },
      { plan: 'varanda', n: 15, noticeDay: 'qua', whatsapp: '11911110002', price: 3490 },
      { plan: 'jardim', n: 40, noticeDay: 'dom', whatsapp: '11911110003', price: 5990 },
    ];
    for (const { plan, n, noticeDay, whatsapp, price } of cases) {
      const { status, json } = await req(app, 'POST', '/api/signup', validSignup({ plan, noticeDay, whatsapp, plants: plantsN(n) }));
      assert.equal(status, 201, plan);
      assert.deepEqual(
        { plan: json.plan, cycle: json.cycle, noticeDay: json.noticeDay, amountCents: json.amountCents },
        { plan, cycle: 'mensal', noticeDay, amountCents: price },
      );
      const c = db.prepare('SELECT plan, cycle, notice_day FROM customers WHERE id = ?').get(json.id) as any;
      assert.deepEqual({ ...c }, { plan, cycle: 'mensal', notice_day: noticeDay });
      assert.equal((db.prepare('SELECT COUNT(*) n FROM plants WHERE customer_id = ?').get(json.id) as any).n, n);
    }
  });

  test('signup anual cobra o valor anual do plano', async () => {
    const { status, json } = await req(app, 'POST', '/api/signup', validSignup({ plan: 'varanda', cycle: 'anual' }));
    assert.equal(status, 201);
    assert.equal(json.cycle, 'anual');
    assert.equal(json.amountCents, 31410);
  });

  test('checkout recebe plano, ciclo e valor', async () => {
    const calls: any[] = [];
    const db2 = openDb(':memory:');
    const spy = createApp({
      db: db2,
      config: { ...loadConfig({}), dbPath: ':memory:', webOrigin: ORIGIN },
      services: { ...silentServices, payment: { createCheckout: async (r: any) => (calls.push(r), { url: 'x' }) } },
    });
    const { json } = await req(spy, 'POST', '/api/signup', validSignup({ plan: 'jardim', cycle: 'anual' }));
    assert.deepEqual(calls, [
      { customerId: json.id, name: 'Maria Souza', email: 'maria@exemplo.com', whatsapp: '11987654321', plan: 'jardim', cycle: 'anual', amountCents: 53910 },
    ]);
  });

  test('signup acima do limite do plano ou acima de 40 plantas é recusado', async () => {
    const r1 = await req(app, 'POST', '/api/signup', validSignup({ plan: 'varanda', plants: plantsN(16) }));
    assert.equal(r1.status, 400);
    assert.ok(r1.json.error.details.some((d: any) => d.field === 'plants' && /plano Jardim \(até 40\)/.test(d.message)));

    const r2 = await req(app, 'POST', '/api/signup', validSignup({ plan: 'jardim', plants: plantsN(41) }));
    assert.equal(r2.status, 400);
    assert.ok(r2.json.error.details.some((d: any) => d.field === 'plants' && /sob consulta/.test(d.message)));
    assert.equal((db.prepare('SELECT COUNT(*) n FROM customers').get() as any).n, 0);
  });

  test('signup recusa plano, ciclo e dia do aviso inválidos ou ausentes', async () => {
    const field = (json: any, f: string) => json.error.details.find((d: any) => d.field === f)?.message ?? '';
    const r1 = await req(app, 'POST', '/api/signup', validSignup({ noticeDay: 'domingo' }));
    assert.equal(r1.status, 400);
    assert.match(field(r1.json, 'noticeDay'), /Dia do aviso inválido/);

    const r2 = await req(app, 'POST', '/api/signup', validSignup({ plan: 'empresa', cycle: 'semanal' }));
    assert.equal(r2.status, 400);
    assert.match(field(r2.json, 'plan'), /Plano inválido/);
    assert.match(field(r2.json, 'cycle'), /Ciclo inválido/);

    const body = validSignup();
    delete (body as any).plan;
    delete (body as any).cycle;
    delete (body as any).noticeDay;
    const r3 = await req(app, 'POST', '/api/signup', body);
    assert.equal(r3.status, 400);
    for (const f of ['plan', 'cycle', 'noticeDay']) assert.ok(field(r3.json, f), f);
    assert.equal((db.prepare('SELECT COUNT(*) n FROM customers').get() as any).n, 0);
  });

  test('signup sem pets é aceito', async () => {
    const body = validSignup();
    delete (body as any).pets;
    assert.equal((await req(app, 'POST', '/api/signup', body)).status, 201);
  });

  test('GET /api/plans devolve a tabela sem login', async () => {
    const { status, json } = await req(app, 'GET', '/api/plans');
    assert.equal(status, 200);
    assert.deepEqual(json, {
      currency: 'BRL',
      plans: [
        { id: 'vaso', name: 'Vaso', maxPlants: 5, prices: { mensal: 1990, anual: 17910 } },
        { id: 'varanda', name: 'Varanda', maxPlants: 15, prices: { mensal: 3490, anual: 31410 } },
        { id: 'jardim', name: 'Jardim', maxPlants: 40, prices: { mensal: 5990, anual: 53910 } },
      ],
      cycles: ['mensal', 'anual'],
      weekdays: ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'],
      enterprise: { minPlants: 41, price: null, note: 'Sob consulta' },
    });
  });

  test('signup sem consentimento LGPD é recusado', async () => {
    for (const lgpdConsent of [false, undefined]) {
      const { status, json } = await req(app, 'POST', '/api/signup', validSignup({ lgpdConsent }));
      assert.equal(status, 400);
      const d = json.error.details.find((x: any) => x.field === 'lgpdConsent');
      assert.match(d.message, /LGPD/);
    }
    assert.equal((db.prepare('SELECT COUNT(*) n FROM customers').get() as any).n, 0);
  });

  test('signup sem plantas, com WhatsApp inválido ou campos faltando é recusado em português', async () => {
    const r1 = await req(app, 'POST', '/api/signup', validSignup({ plants: [] }));
    assert.equal(r1.status, 400);
    assert.match(r1.json.error.message, /inválidos/);
    const r2 = await req(app, 'POST', '/api/signup', validSignup({ whatsapp: '123' }));
    assert.ok(r2.json.error.details.some((d: any) => d.field === 'whatsapp'));
    const r3 = await req(app, 'POST', '/api/signup', { lgpdConsent: true });
    assert.ok(r3.json.error.details.some((d: any) => d.field === 'name' && /obrigatório/.test(d.message)));
  });

  test('signup recusa WhatsApp já em andamento', async () => {
    assert.equal((await req(app, 'POST', '/api/signup', validSignup())).status, 201);
    const { status, json } = await req(app, 'POST', '/api/signup', validSignup());
    assert.equal(status, 409);
    assert.equal(json.error.code, 'whatsapp_ja_cadastrado');
  });

  test('signup exige JSON', async () => {
    const res = await app.request('/api/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'name=x',
    });
    assert.equal(res.status, 415);
  });

  test('limite de requisições no signup', async () => {
    const limited = setup({ signup: 2 }).app;
    const codes = [];
    for (let i = 0; i < 3; i++) codes.push((await req(limited, 'POST', '/api/signup', { lgpdConsent: false })).status);
    assert.deepEqual(codes, [400, 400, 429]);
  });

  test('CORS só libera a origem do front', async () => {
    const ok = await app.request('/api/health', { headers: { origin: ORIGIN } });
    assert.equal(ok.headers.get('access-control-allow-origin'), ORIGIN);
    assert.equal(ok.headers.get('access-control-allow-credentials'), 'true');
    const bad = await app.request('/api/health', { headers: { origin: 'https://malicioso.exemplo' } });
    assert.notEqual(bad.headers.get('access-control-allow-origin'), 'https://malicioso.exemplo');
  });

  test('rota inexistente devolve erro JSON', async () => {
    const { status, json } = await req(app, 'GET', '/api/nada');
    assert.equal(status, 404);
    assert.equal(json.error.message, 'Rota não encontrada.');
  });
});

describe('autenticação da equipe', () => {
  let app: App;
  let db: DB;
  beforeEach(async () => {
    ({ app, db } = setup({ login: 3 }));
    await createStaff(db);
  });

  test('rotas protegidas recusam sem sessão', async () => {
    for (const [method, path] of [
      ['GET', '/api/customers'],
      ['GET', '/api/customers/1'],
      ['GET', '/api/metrics'],
      ['GET', '/api/reminders/week'],
      ['DELETE', '/api/customers/1'],
      ['PATCH', '/api/plants/1'],
      ['GET', '/api/auth/me'],
    ] as const) {
      const { status, json } = await req(app, method, path);
      assert.equal(status, 401, `${method} ${path}`);
      assert.equal(json.error.code, 'nao_autenticado');
    }
  });

  test('login com senha errada falha; com a certa cria sessão em cookie seguro', async () => {
    const bad = await req(app, 'POST', '/api/auth/login', { ...STAFF, password: 'errada-errada' });
    assert.equal(bad.status, 401);
    assert.equal(bad.json.error.message, 'E-mail ou senha incorretos.');
    const unknown = await req(app, 'POST', '/api/auth/login', { email: 'ninguem@x.com', password: 'x' });
    assert.equal(unknown.status, 401);

    const { res, status, json } = await req(app, 'POST', '/api/auth/login', { ...STAFF, email: 'EQUIPE@teste.local' });
    assert.equal(status, 200);
    assert.equal(json.user.email, STAFF.email);
    const sc = res.headers.get('set-cookie')!;
    assert.match(sc, /pb_session=/);
    assert.match(sc, /HttpOnly/);
    assert.match(sc, /SameSite=Lax/);

    const cookie = sc.split(';')[0]!;
    const me = await req(app, 'GET', '/api/auth/me', undefined, cookie);
    assert.equal(me.status, 200);
    assert.equal(me.json.user.name, 'Equipe Teste');
    // O banco guarda só o hash do token.
    const stored = db.prepare('SELECT token_hash FROM sessions').get() as any;
    assert.notEqual(stored.token_hash, cookie.split('=')[1]);

    const out = await req(app, 'POST', '/api/auth/logout', undefined, cookie);
    assert.equal(out.status, 200);
    assert.equal((await req(app, 'GET', '/api/auth/me', undefined, cookie)).status, 401);
  });

  test('cookie fica Secure em produção', async () => {
    const db2 = openDb(':memory:');
    await createStaff(db2);
    const prod = createApp({
      db: db2,
      config: { ...loadConfig({ NODE_ENV: 'production' }), dbPath: ':memory:' },
      services: silentServices,
    });
    const { res } = await req(prod, 'POST', '/api/auth/login', STAFF);
    assert.match(res.headers.get('set-cookie')!, /Secure/);
  });

  test('limite de tentativas de login', async () => {
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await req(app, 'POST', '/api/auth/login', { ...STAFF, password: 'x' })).status);
    assert.deepEqual(codes, [401, 401, 401, 429]);
  });

  test('sessão expirada é recusada', async () => {
    const cookie = await login(app);
    run(db, 'UPDATE sessions SET expires_at = ?', new Date(Date.now() - 1000).toISOString());
    assert.equal((await req(app, 'GET', '/api/auth/me', undefined, cookie)).status, 401);
  });
});

describe('painel da equipe', () => {
  let app: App;
  let db: DB;
  let cookie: string;
  const as = (method: string, path: string, body?: unknown) => req(app, method, path, body, cookie);

  beforeEach(async () => {
    ({ app, db } = setup());
    await createStaff(db);
    cookie = await login(app);
  });

  async function signup(overrides: Record<string, unknown> = {}) {
    const { json } = await req(app, 'POST', '/api/signup', validSignup(overrides));
    return json.id as number;
  }

  test('lista e filtra clientes por status e busca', async () => {
    const a = await signup();
    await signup({ name: 'João Lima', whatsapp: '21912345678', email: null, city: 'Niterói' });
    await as('PATCH', `/api/customers/${a}/status`, { status: 'ativo' });

    const allC = await as('GET', '/api/customers');
    assert.equal(allC.json.total, 2);
    assert.equal(allC.json.items[0].plantCount, 2);
    assert.deepEqual(
      allC.json.items.map((c: any) => [c.plan, c.cycle, c.noticeDay]),
      [['vaso', 'mensal', 'seg'], ['vaso', 'mensal', 'seg']],
    );

    const ativos = await as('GET', '/api/customers?status=ativo');
    assert.deepEqual(ativos.json.items.map((c: any) => c.id), [a]);
    assert.equal((await as('GET', '/api/customers?q=niter')).json.total, 1);
    assert.equal((await as('GET', '/api/customers?q=91234')).json.total, 1);
    assert.equal((await as('GET', '/api/customers?status=xyz')).status, 400);
  });

  test('detalhe, edição de planta, lembretes e interações', async () => {
    const id = await signup();
    const detail = await as('GET', `/api/customers/${id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.json.customer.plan, 'vaso');
    assert.equal(detail.json.customer.cycle, 'mensal');
    assert.equal(detail.json.customer.noticeDay, 'seg');
    assert.equal(detail.json.pets.length, 1);
    const plantId = detail.json.plants[0].id;

    const edit = await as('PATCH', `/api/plants/${plantId}`, { species: 'Monstera deliciosa', toxicity: 'toxica' });
    assert.equal(edit.status, 200);
    assert.equal(edit.json.plant.toxicity, 'toxica');
    assert.equal(edit.json.plant.nickname, 'Costela', 'campos não enviados ficam como estavam');
    assert.equal((await as('PATCH', `/api/plants/${plantId}`, { toxicity: 'talvez' })).status, 400);

    // 6ª planta pelo painel também é recusada no Vaso.
    for (let i = 3; i <= 5; i++) assert.equal((await as('POST', `/api/customers/${id}/plants`, plant(i))).status, 201);
    const sixth = await as('POST', `/api/customers/${id}/plants`, plant(6));
    assert.equal(sixth.status, 409);
    assert.equal(sixth.json.error.code, 'limite_de_plantas');
    assert.match(sixth.json.error.message, /Vaso cobre no máximo 5 plantas/);

    const today = todayISO();
    const r = await as('POST', '/api/reminders', { plantId, type: 'rega', nextDate: today, frequencyDays: 7 });
    assert.equal(r.status, 201);
    await as('POST', '/api/reminders', { plantId, type: 'revisao', nextDate: addDays(today, 30) });
    let week = await as('GET', '/api/reminders/week');
    assert.equal(week.json.items.length, 1);
    assert.equal(week.json.items[0].customerName, 'Maria Souza');

    const done = await as('POST', `/api/reminders/${r.json.reminder.id}/done`);
    assert.equal(done.json.reminder.doneAt, today);
    assert.equal(done.json.reminder.nextDate, addDays(today, 7));

    const upd = await as('PATCH', `/api/reminders/${r.json.reminder.id}`, { frequencyDays: 3 });
    assert.equal(upd.json.reminder.frequencyDays, 3);
    assert.equal((await as('POST', '/api/reminders', { plantId, type: 'poda', nextDate: today })).status, 400);
    assert.equal((await as('POST', '/api/reminders', { plantId, type: 'rega', nextDate: '2026-02-30' })).status, 400);
    assert.equal((await as('DELETE', `/api/reminders/${r.json.reminder.id}`)).status, 200);

    const it = await as('POST', `/api/customers/${id}/interactions`, {
      minutes: 12,
      question: 'Costela-de-adão é tóxica para gato?',
      answerSummary: 'Sim, irritante oral. Manter fora do alcance.',
    });
    assert.equal(it.status, 201);
    assert.equal(it.json.interaction.staffName, 'Equipe Teste');

    const again = await as('GET', `/api/customers/${id}`);
    assert.equal(again.json.interactions.length, 1);
    assert.equal(again.json.minutesThisMonth, 12);
    assert.equal(again.json.plants.length, 5);
    assert.equal(again.json.plants[0].reminders.length, 1);
  });

  test('painel adiciona plantas até o limite do plano do cliente', async () => {
    const id = await signup({ plan: 'varanda', plants: plantsN(14) });
    assert.equal((await as('POST', `/api/customers/${id}/plants`, plant(15))).status, 201);
    const extra = await as('POST', `/api/customers/${id}/plants`, plant(16));
    assert.equal(extra.status, 409);
    assert.match(extra.json.error.message, /Varanda cobre no máximo 15 plantas/);
  });

  test('anual: ativação e renovação andam 365 dias e 12 meses', async () => {
    const today = todayISO();
    const id = await signup({ plan: 'jardim', cycle: 'anual', noticeDay: 'sex' });
    const act = await as('PATCH', `/api/customers/${id}/status`, { status: 'ativo', startDate: today });
    assert.equal(act.json.customer.renewalDate, addDays(today, 365));
    assert.equal(act.json.customer.monthsPaid, 12);
    const ren = await as('POST', `/api/customers/${id}/renew`);
    assert.equal(ren.json.customer.renewalDate, addDays(today, 730));
    assert.equal(ren.json.customer.monthsPaid, 24);
    assert.equal(ren.json.customer.noticeDay, 'sex');
  });

  test('renovação com atraso conta a partir de hoje; reativação não reaproveita vencimento passado', async () => {
    const today = todayISO();
    const id = await signup({ cycle: 'mensal' });
    await as('PATCH', `/api/customers/${id}/status`, { status: 'ativo', startDate: addDays(today, -90) });
    // Venceu há 60 dias: paga hoje e ganha 30 dias a partir de hoje, não de 60 dias atrás.
    const ren = await as('POST', `/api/customers/${id}/renew`);
    assert.equal(ren.json.customer.renewalDate, addDays(today, 30));
    assert.equal(ren.json.customer.monthsPaid, 2);
    // Em dia: soma ao vencimento (não perde os dias que sobravam).
    const early = await as('POST', `/api/customers/${id}/renew`);
    assert.equal(early.json.customer.renewalDate, addDays(today, 60));

    // Cancelado com vencimento no passado e reativado: novo ciclo conta de hoje.
    const id2 = await signup({ whatsapp: '21912345678' });
    await as('PATCH', `/api/customers/${id2}/status`, { status: 'ativo', startDate: addDays(today, -90) });
    await as('PATCH', `/api/customers/${id2}/status`, { status: 'cancelado', reason: 'Pausa' });
    const back = await as('PATCH', `/api/customers/${id2}/status`, { status: 'ativo' });
    assert.equal(back.json.customer.renewalDate, addDays(today, 30));
    assert.equal(back.json.customer.monthsPaid, 2);

    // Cancelado e reativado ainda dentro do vencimento: nada novo foi pago.
    const id3 = await signup({ whatsapp: '31912345678' });
    await as('PATCH', `/api/customers/${id3}/status`, { status: 'ativo', startDate: today });
    await as('PATCH', `/api/customers/${id3}/status`, { status: 'cancelado', reason: 'Engano' });
    const undo = await as('PATCH', `/api/customers/${id3}/status`, { status: 'ativo' });
    assert.equal(undo.json.customer.renewalDate, addDays(today, 30));
    assert.equal(undo.json.customer.monthsPaid, 1);
  });

  test('cancelar exige motivo', async () => {
    const id = await signup();
    const noReason = await as('PATCH', `/api/customers/${id}/status`, { status: 'cancelado' });
    assert.equal(noReason.status, 400);
    assert.ok(noReason.json.error.details.some((d: any) => d.field === 'reason'));
    const ok = await as('PATCH', `/api/customers/${id}/status`, { status: 'cancelado', reason: 'Achou caro' });
    assert.equal(ok.json.customer.status, 'cancelado');
    assert.equal(ok.json.customer.cancelReason, 'Achou caro');
  });

  test('métricas', async () => {
    const today = todayISO();
    const a = await signup();
    const b = await signup({ whatsapp: '21912345678' });
    const c = await signup({ whatsapp: '31912345678' });
    await signup({ whatsapp: '41912345678' }); // continua aguardando pagamento
    // d: anual há 40 dias — não entra na taxa de renovação do 2º mês.
    const d = await signup({ whatsapp: '51912345678', plan: 'jardim', cycle: 'anual' });

    // a: começou há 40 dias e renovou; b: começou há 35 dias e não renovou; c: começou hoje.
    await as('PATCH', `/api/customers/${a}/status`, { status: 'ativo', startDate: addDays(today, -40) });
    await as('POST', `/api/customers/${a}/renew`);
    await as('PATCH', `/api/customers/${b}/status`, { status: 'ativo', startDate: addDays(today, -35) });
    await as('PATCH', `/api/customers/${b}/status`, { status: 'cancelado', reason: 'Achou caro' });
    await as('PATCH', `/api/customers/${c}/status`, { status: 'ativo' });
    await as('PATCH', `/api/customers/${d}/status`, { status: 'ativo', startDate: addDays(today, -40) });

    await as('POST', `/api/customers/${a}/interactions`, { minutes: 20, question: 'É tóxica?', topic: 'toxicidade' });
    await as('POST', `/api/customers/${a}/interactions`, { minutes: 15, question: 'Lírio faz mal?', topic: 'Toxicidade' });
    await as('POST', `/api/customers/${c}/interactions`, { minutes: 5, question: 'Quanto regar?' });

    const { status, json } = await as('GET', '/api/metrics');
    assert.equal(status, 200);
    assert.equal(json.customers.activePaying, 3);
    assert.equal(json.customers.awaitingPayment, 1);
    assert.equal(json.customers.cancelled, 1);
    assert.deepEqual(json.customers.byPlan, { vaso: 2, varanda: 0, jardim: 1 });
    assert.deepEqual(json.customers.byCycle, { mensal: 2, anual: 1 });
    assert.equal(json.newThisWeek.signups, 5);
    assert.equal(json.newThisWeek.activations, 1);
    assert.deepEqual(json.secondMonthRenewal, { eligible: 2, renewed: 1, rate: 0.5 });
    assert.equal(json.minutesThisMonth.totalMinutes, 40);
    assert.equal(json.minutesThisMonth.avgPerActiveCustomer, 13.3);
    assert.deepEqual(json.minutesThisMonth.customersOverLimit.map((r: any) => [r.customerId, r.minutes]), [[a, 35]]);
    assert.deepEqual(json.cancellationReasons, [{ reason: 'Achou caro', count: 1 }]);
    assert.equal(json.topQuestions[0].count, 2);
    assert.match(json.topQuestions[0].question, /toxicidade/i);
    assert.deepEqual(json.goals, { payingCustomers: 30, secondMonthRenewalRate: 0.6, aiCostMaxShareOfPlan: 0.2 });
    assert.equal(json.aiCostThisMonth.requests, 0);
    assert.equal(json.funnel.length, 7, 'funil da conversa até o pagamento');
    assert.equal(json.funnel[0].etapa, 'Conversas');
    assert.equal(json.funnel.at(-1).etapa, 'Pagaram');
  });

  test('exclusão LGPD apaga todos os dados do cliente', async () => {
    const id = await signup();
    const other = await signup({ whatsapp: '21912345678' });
    const plantId = (await as('GET', `/api/customers/${id}`)).json.plants[0].id;
    await as('POST', '/api/reminders', { plantId, type: 'rega', nextDate: todayISO() });
    await as('POST', `/api/customers/${id}/interactions`, { minutes: 3, question: 'Oi' });

    const del = await as('DELETE', `/api/customers/${id}`);
    assert.equal(del.status, 200);
    assert.equal(del.json.deleted, id);

    const count = (sql: string) => (db.prepare(sql).get(id) as any).n;
    assert.equal(count('SELECT COUNT(*) n FROM customers WHERE id = ?'), 0);
    assert.equal(count('SELECT COUNT(*) n FROM pets WHERE customer_id = ?'), 0);
    assert.equal(count('SELECT COUNT(*) n FROM plants WHERE customer_id = ?'), 0);
    assert.equal(count('SELECT COUNT(*) n FROM interactions WHERE customer_id = ?'), 0);
    assert.equal((db.prepare('SELECT COUNT(*) n FROM reminders').get() as any).n, 0);
    assert.equal((await as('GET', `/api/customers/${id}`)).status, 404);
    assert.equal((await as('DELETE', `/api/customers/${id}`)).status, 404);
    // Outros clientes continuam lá.
    assert.equal((await as('GET', `/api/customers/${other}`)).status, 200);
  });
});

describe('migração do banco', () => {
  test('banco da v1 ganha plano, ciclo e dia do aviso com valores padrão', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plantabem-mig-'));
    const file = path.join(dir, 'antigo.db');
    try {
      const old = new DatabaseSync(file);
      old.exec(MIGRATIONS[0]!);
      old.exec('PRAGMA user_version = 1');
      const now = new Date().toISOString();
      old
        .prepare(
          `INSERT INTO customers (name, whatsapp, city, status, months_paid, lgpd_consent, lgpd_consent_at, created_at, updated_at)
           VALUES ('Cliente Antigo', '11987654321', 'Campinas', 'ativo', 2, 1, ?, ?, ?)`,
        )
        .run(now, now, now);
      old.close();

      const db = openDb(file);
      assert.equal((db.prepare('PRAGMA user_version').get() as any).user_version, MIGRATIONS.length);
      const c = db.prepare('SELECT name, plan, cycle, notice_day, months_paid FROM customers').get() as any;
      assert.deepEqual({ ...c }, { name: 'Cliente Antigo', plan: 'vaso', cycle: 'mensal', notice_day: 'seg', months_paid: 2 });
      assert.throws(() => db.prepare(`UPDATE customers SET plan = 'empresa'`).run());
      db.close();

      // Reabrir não roda a migração de novo.
      openDb(file).close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
