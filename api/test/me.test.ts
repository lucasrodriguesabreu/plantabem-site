import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { all, get, openDb, run } from '../src/db.ts';
import { addDays, todayISO } from '../src/lib/dates.ts';
import { NoopAssistant } from '../src/services/assistant.ts';
import { DisabledGoogleAuth } from '../src/services/google.ts';
import { NoopWhatsAppService } from '../src/services/whatsapp.ts';
import { FixedWeather, type WeatherService } from '../src/services/weather.ts';

const ORIGIN = 'http://localhost:5173';

function setup(weather?: WeatherService, env: Record<string, string> = {}) {
  const db = openDb(':memory:');
  const whatsapp = new NoopWhatsAppService({ quiet: true });
  const config = { ...loadConfig(env), dbPath: ':memory:', webOrigin: ORIGIN };
  const app = createApp({
    db,
    config,
    services: {
      whatsapp,
      payment: { createCheckout: async () => ({ url: '' }) },
      assistant: new NoopAssistant(),
      google: new DisabledGoogleAuth(),
      weather,
    },
    limits: { signup: 1000, login: 1000 },
  });
  return { db, app, whatsapp };
}
type Ctx = ReturnType<typeof setup>;

async function req(ctx: Ctx, method: string, path: string, body?: unknown, cookie?: string) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  const res = await ctx.app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await res.json()) as any;
  return { res, status: res.status, json };
}

const plant = (nickname: string) => ({ nickname, light: 'meia_sombra', potType: 'barro', environment: 'dentro' });

async function signup(ctx: Ctx, whatsapp: string, name = 'Maria Souza') {
  const r = await req(ctx, 'POST', '/api/signup', {
    name,
    whatsapp,
    email: null,
    city: 'São Paulo',
    lgpdConsent: true,
    plan: 'vaso',
    cycle: 'mensal',
    noticeDay: 'seg',
    pets: [{ species: 'gato', name: 'Mingau' }],
    plants: [plant('Costela'), plant('Lírio')],
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.id as number;
}

function lastCode(ctx: Ctx): string {
  const msg = ctx.whatsapp.sent.at(-1);
  if (msg?.kind === 'auth') return msg.code;
  assert.ok(msg && msg.kind === 'text', 'esperava um texto com o código');
  const m = /(\d{6})/.exec(msg.text);
  assert.ok(m, 'o texto deveria ter 6 dígitos');
  return m[1]!;
}

async function login(ctx: Ctx, whatsapp: string): Promise<string> {
  const asked = await req(ctx, 'POST', '/api/me/login/code', { whatsapp });
  assert.equal(asked.status, 200);
  const code = lastCode(ctx);
  const v = await req(ctx, 'POST', '/api/me/login/verify', { whatsapp, code });
  assert.equal(v.status, 200, JSON.stringify(v.json));
  const cookie = v.res.headers.get('set-cookie');
  assert.ok(cookie?.startsWith('pb_cliente='));
  return cookie!.split(';')[0]!;
}

describe('área do cliente: login', () => {
  test('número sem cadastro recebe a mesma resposta e nada é enviado', async () => {
    const ctx = setup();
    const r = await req(ctx, 'POST', '/api/me/login/code', { whatsapp: '(11) 90000-0000' });
    assert.equal(r.status, 200);
    assert.equal(ctx.whatsapp.sent.length, 0);
  });

  test('código pelo WhatsApp abre a sessão; sem cookie é 401', async () => {
    const ctx = setup();
    await signup(ctx, '(11) 98765-4321');
    assert.equal((await req(ctx, 'GET', '/api/me/dashboard')).status, 401);
    const cookie = await login(ctx, '11 98765-4321');
    const sent = ctx.whatsapp.sent.at(-1)!;
    assert.equal(sent.to, '5511987654321');
    const me = await req(ctx, 'GET', '/api/me', undefined, cookie);
    assert.equal(me.status, 200);
    assert.equal(me.json.user.name, 'Maria Souza');
    assert.equal(me.json.user.maxPlants, 5);
  });

  test('com o modelo de autenticação configurado, o código vai pelo modelo (texto e botão de copiar)', async () => {
    const ctx = setup(undefined, { WHATSAPP_LOGIN_TEMPLATE: 'codigo_acesso' });
    await signup(ctx, '(11) 98765-4321');
    await req(ctx, 'POST', '/api/me/login/code', { whatsapp: '11987654321' });
    const sent = ctx.whatsapp.sent.at(-1)!;
    assert.equal(sent.kind, 'auth');
    assert.ok(sent.kind === 'auth' && sent.name === 'codigo_acesso' && /^\d{6}$/.test(sent.code));
    const cookie = await login(ctx, '11987654321');
    assert.ok(cookie, 'o código do modelo abre a sessão');
  });

  test('o número com ou sem o nono dígito encontra o mesmo cadastro', async () => {
    const ctx = setup();
    await signup(ctx, '(11) 98765-4321');
    await req(ctx, 'POST', '/api/me/login/code', { whatsapp: '(11) 8765-4321' });
    assert.equal(ctx.whatsapp.sent.length, 1);
  });

  test('o código vai para o número que a Meta usa na conversa (sem o nono dígito)', async () => {
    const ctx = setup();
    await signup(ctx, '(11) 98765-4321');
    const now = new Date().toISOString();
    // O cliente já escreveu e a Meta informou o wa_id sem o 9.
    run(ctx.db, `INSERT INTO wa_contacts (phone, last_inbound_at, created_at) VALUES ('551187654321', ?, ?)`, now, now);
    await login(ctx, '(11) 98765-4321');
    assert.equal(ctx.whatsapp.sent.at(-1)!.to, '551187654321');
  });

  test('código errado 5 vezes invalida o código', async () => {
    const ctx = setup();
    await signup(ctx, '(11) 98765-4321');
    await req(ctx, 'POST', '/api/me/login/code', { whatsapp: '11987654321' });
    const good = lastCode(ctx);
    const wrong = good === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      assert.equal((await req(ctx, 'POST', '/api/me/login/verify', { whatsapp: '11987654321', code: wrong })).status, 401);
    }
    const r = await req(ctx, 'POST', '/api/me/login/verify', { whatsapp: '11987654321', code: good });
    assert.equal(r.status, 401);
  });

  test('pedir um código novo invalida o anterior', async () => {
    const ctx = setup();
    await signup(ctx, '(11) 98765-4321');
    await req(ctx, 'POST', '/api/me/login/code', { whatsapp: '11987654321' });
    const first = lastCode(ctx);
    await req(ctx, 'POST', '/api/me/login/code', { whatsapp: '11987654321' });
    const second = lastCode(ctx);
    if (first !== second) {
      assert.equal((await req(ctx, 'POST', '/api/me/login/verify', { whatsapp: '11987654321', code: first })).status, 401);
    }
    assert.equal((await req(ctx, 'POST', '/api/me/login/verify', { whatsapp: '11987654321', code: second })).status, 200);
  });

  test('cliente cancelado não entra', async () => {
    const ctx = setup();
    const id = await signup(ctx, '(11) 98765-4321');
    run(ctx.db, `UPDATE customers SET status = 'cancelado' WHERE id = ?`, id);
    await req(ctx, 'POST', '/api/me/login/code', { whatsapp: '11987654321' });
    assert.equal(ctx.whatsapp.sent.length, 0);
  });

  test('sair encerra a sessão', async () => {
    const ctx = setup();
    await signup(ctx, '(11) 98765-4321');
    const cookie = await login(ctx, '11987654321');
    assert.equal((await req(ctx, 'POST', '/api/me/logout', undefined, cookie)).status, 200);
    assert.equal((await req(ctx, 'GET', '/api/me', undefined, cookie)).status, 401);
  });

  test('entrar com o Google sem configuração devolve 503', async () => {
    const ctx = setup();
    const r = await req(ctx, 'POST', '/api/me/login/google', { credential: 'x'.repeat(20) });
    assert.equal(r.status, 503);
  });
});

describe('área do cliente: plantas e painel', () => {
  test('painel traz resumo, plantas, pets e lembretes do próprio cliente', async () => {
    const ctx = setup();
    const id = await signup(ctx, '(11) 98765-4321');
    const p = get<{ id: number }>(ctx.db, 'SELECT id FROM plants WHERE customer_id = ? ORDER BY id LIMIT 1', id)!;
    run(ctx.db, `UPDATE plants SET toxicity = 'toxica', health = 'atencao' WHERE id = ?`, p.id);
    run(
      ctx.db,
      `INSERT INTO reminders (plant_id, type, next_date, frequency_days, created_at) VALUES (?, 'rega', ?, 7, ?)`,
      p.id,
      todayISO(),
      new Date().toISOString(),
    );
    const cookie = await login(ctx, '11987654321');
    const d = await req(ctx, 'GET', '/api/me/dashboard', undefined, cookie);
    assert.equal(d.status, 200);
    assert.equal(d.json.summary.plants, 2);
    assert.equal(d.json.summary.maxPlants, 5);
    assert.equal(d.json.summary.toxica, 1);
    assert.equal(d.json.summary.incerta, 1);
    assert.equal(d.json.summary.atencao, 1);
    assert.equal(d.json.summary.thisWeek, 1);
    assert.equal(d.json.pets.length, 1);
    assert.equal(d.json.reminders[0].plantNickname, 'Costela');

    const done = await req(ctx, 'POST', `/api/me/reminders/${d.json.reminders[0].id}/done`, undefined, cookie);
    assert.equal(done.status, 200);
    const detail = await req(ctx, 'GET', `/api/me/plants/${p.id}`, undefined, cookie);
    assert.equal(detail.json.records[0].title, 'Rega feita');
  });

  test('a semana dia a dia: todas as plantas ou só a da ficha, com a previsão do tempo', async () => {
    const today = todayISO();
    const forecast = Array.from({ length: 7 }, (_, i) => ({ date: addDays(today, i), tMax: i === 1 ? 34 : 26, tMin: 18, rainMm: 0, rainProb: 0, code: 0 }));
    const withWeather = setup(new FixedWeather(forecast));
    const id = await signup(withWeather, '(11) 98765-4321');
    const [costela, lirio] = all<{ id: number }>(withWeather.db, 'SELECT id FROM plants WHERE customer_id = ? ORDER BY id', id);
    run(withWeather.db, `UPDATE plants SET light = 'sol_direto' WHERE id = ?`, lirio!.id);
    run(withWeather.db, `INSERT INTO reminders (plant_id, type, next_date, frequency_days, created_at) VALUES (?, 'rega', ?, 3, ?)`, costela!.id, today, new Date().toISOString());
    const cookie = await login(withWeather, '11987654321');

    // Antes de pagar (teste grátis): só os 3 primeiros dias.
    const trial = await req(withWeather, 'GET', '/api/me/semana', undefined, cookie);
    assert.equal(trial.json.days.length, 3);
    assert.equal(trial.json.trial, true);

    run(withWeather.db, `UPDATE customers SET status = 'ativo' WHERE id = ?`, id);
    const all7 = await req(withWeather, 'GET', '/api/me/semana', undefined, cookie);
    assert.equal(all7.json.trial, false);
    assert.equal(all7.status, 200);
    assert.equal(all7.json.days.length, 7);
    assert.equal(all7.json.hasWeather, true);
    assert.equal(all7.json.days[0].tasks[0].plant, 'Costela');
    assert.equal(all7.json.days[0].tasks[0].label, 'regar se a terra estiver seca');
    assert.ok(all7.json.days[1].tasks.some((t: any) => t.plant === 'Lírio' && t.care === 'sol'), '34° tira do sol a planta de sol direto');

    // O contador do painel é a mesma conta da folhinha.
    const dash = await req(withWeather, 'GET', '/api/me/dashboard', undefined, cookie);
    const tasks = all7.json.days.reduce((n: number, d: any) => n + d.tasks.length, 0);
    assert.equal(dash.json.summary.thisWeek, tasks);

    const one = await req(withWeather, 'GET', `/api/me/semana?planta=${costela!.id}`, undefined, cookie);
    assert.deepEqual(one.json.plants.map((p: any) => p.nickname), ['Costela']);
    assert.ok(one.json.days.every((d: any) => d.tasks.every((t: any) => t.plant === 'Costela')));

    await signup(withWeather, '(21) 99876-5432', 'Bruno');
    const cookieB = await login(withWeather, '21998765432');
    assert.equal((await req(withWeather, 'GET', `/api/me/semana?planta=${costela!.id}`, undefined, cookieB)).status, 404, 'planta de outro cliente');
    assert.equal((await req(withWeather, 'GET', '/api/me/semana')).status, 401);
  });

  test('cadastrar planta: entra em análise, gera registro e respeita o limite do plano', async () => {
    const ctx = setup();
    await signup(ctx, '(11) 98765-4321');
    const cookie = await login(ctx, '11987654321');
    const created = await req(ctx, 'POST', '/api/me/plants', { ...plant('Jiboia'), toxicity: 'segura', location: 'sala' }, cookie);
    assert.equal(created.status, 201);
    assert.equal(created.json.plant.toxicity, 'incerta');
    assert.equal(created.json.plant.location, 'sala');
    const detail = await req(ctx, 'GET', `/api/me/plants/${created.json.plant.id}`, undefined, cookie);
    assert.equal(detail.json.records[0].kind, 'cadastro');

    assert.equal((await req(ctx, 'POST', '/api/me/plants', plant('P4'), cookie)).status, 201);
    assert.equal((await req(ctx, 'POST', '/api/me/plants', plant('P5'), cookie)).status, 201);
    const over = await req(ctx, 'POST', '/api/me/plants', plant('P6'), cookie);
    assert.equal(over.status, 409);
    assert.equal(over.json.error.code, 'limite_de_plantas');
  });

  test('editar planta não mexe na toxicidade', async () => {
    const ctx = setup();
    const id = await signup(ctx, '(11) 98765-4321');
    const p = get<{ id: number }>(ctx.db, 'SELECT id FROM plants WHERE customer_id = ? LIMIT 1', id)!;
    const cookie = await login(ctx, '11987654321');
    assert.equal((await req(ctx, 'PATCH', `/api/me/plants/${p.id}`, { toxicity: 'segura' }, cookie)).status, 400);
    const ok = await req(ctx, 'PATCH', `/api/me/plants/${p.id}`, { nickname: 'Costela da sala', toxicity: 'segura' }, cookie);
    assert.equal(ok.status, 200);
    assert.equal(ok.json.plant.nickname, 'Costela da sala');
    assert.equal(ok.json.plant.toxicity, 'incerta');
  });

  test('um cliente não vê nem edita plantas de outro', async () => {
    const ctx = setup();
    const a = await signup(ctx, '(11) 98765-4321', 'Ana');
    await signup(ctx, '(21) 99876-5432', 'Bruno');
    const plantOfA = get<{ id: number }>(ctx.db, 'SELECT id FROM plants WHERE customer_id = ? LIMIT 1', a)!.id;
    const cookieB = await login(ctx, '21998765432');
    assert.equal((await req(ctx, 'GET', `/api/me/plants/${plantOfA}`, undefined, cookieB)).status, 404);
    assert.equal((await req(ctx, 'PATCH', `/api/me/plants/${plantOfA}`, { nickname: 'x' }, cookieB)).status, 404);
    assert.equal((await req(ctx, 'GET', '/api/me/photos/1', undefined, cookieB)).status, 404);
    const d = await req(ctx, 'GET', '/api/me/dashboard', undefined, cookieB);
    assert.ok(d.json.plants.every((p: { customerId: number }) => p.customerId !== a));
  });

  test('a sessão de cliente não abre as rotas da equipe', async () => {
    const ctx = setup();
    await signup(ctx, '(11) 98765-4321');
    const cookie = await login(ctx, '11987654321');
    assert.equal((await req(ctx, 'GET', '/api/customers', undefined, cookie)).status, 401);
  });
});
