import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, test } from 'node:test';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { all, get, openDb, run } from '../src/db.ts';
import { hashPassword } from '../src/lib/password.ts';
import type { Assistant, EvaluationResult, PhotoEvaluation, PhotoEvaluationInput } from '../src/services/assistant.ts';
import { NoopAssistant } from '../src/services/assistant.ts';
import { DisabledGoogleAuth } from '../src/services/google.ts';
import { NoopWhatsAppService } from '../src/services/whatsapp.ts';

const ORIGIN = 'http://localhost:5173';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'plantabem-fotos-'));
after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

const GOOD: PhotoEvaluation = {
  fotos_boas: true, o_que_melhorar: null, especie: 'Costela-de-adão (Monstera deliciosa)',
  estado: 'atencao', toxicidade: 'toxica', titulo: 'Excesso de rega', orientacao: 'Espere a terra secar.',
};

/** Claude falso da avaliação: devolve o próximo resultado do roteiro e guarda o que recebeu. */
class FakeEvaluator extends NoopAssistant implements Assistant {
  results: (PhotoEvaluation | null)[] = [];
  inputs: PhotoEvaluationInput[] = [];
  override async evaluate(input: PhotoEvaluationInput): Promise<EvaluationResult> {
    this.inputs.push(input);
    const evaluation = this.results.shift() ?? null;
    return {
      evaluation,
      usage: [{ model: 'claude-opus-5-5', inputTokens: 2000, outputTokens: 300, cacheReadTokens: 1000, cacheWriteTokens: 0 }],
    };
  }
}

function setup(assistant: Assistant = new FakeEvaluator()) {
  const db = openDb(':memory:');
  const whatsapp = new NoopWhatsAppService({ quiet: true });
  const mediaDir = fs.mkdtempSync(path.join(tmpRoot, 'media-'));
  const config = { ...loadConfig({}), dbPath: ':memory:', webOrigin: ORIGIN, mediaDir };
  const app = createApp({
    db,
    config,
    services: { whatsapp, payment: { createCheckout: async () => ({ url: '' }) }, assistant, google: new DisabledGoogleAuth() },
    limits: { signup: 1000, login: 1000 },
  });
  return { db, app, whatsapp, mediaDir, assistant };
}
type Ctx = ReturnType<typeof setup>;

async function json(ctx: Ctx, method: string, p: string, body?: unknown, cookie?: string) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  const res = await ctx.app.request(p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as any, res };
}

/** Cadastra um cliente com uma planta, ativa a assinatura e entra na área do cliente. */
async function customerWithPlant(ctx: Ctx, whatsapp: string, active = true) {
  const r = await json(ctx, 'POST', '/api/signup', {
    name: 'Maria Souza', whatsapp, email: null, city: 'São Paulo', lgpdConsent: true,
    plan: 'vaso', cycle: 'mensal', noticeDay: 'seg', pets: [],
    plants: [{ nickname: 'Costela', light: 'meia_sombra', potType: 'barro', environment: 'dentro' }],
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const customerId = r.json.id as number;
  if (active) run(ctx.db, `UPDATE customers SET status = 'ativo' WHERE id = ?`, customerId);
  await json(ctx, 'POST', '/api/me/login/code', { whatsapp });
  const sent = ctx.whatsapp.sent.at(-1) as { text: string };
  const code = /(\d{6})/.exec(sent.text)![1]!;
  const v = await json(ctx, 'POST', '/api/me/login/verify', { whatsapp, code });
  assert.equal(v.status, 200, JSON.stringify(v.json));
  const cookie = v.res.headers.get('set-cookie')!.split(';')[0]!;
  const plantId = get<{ id: number }>(ctx.db, 'SELECT id FROM plants WHERE customer_id = ?', customerId)!.id;
  return { customerId, plantId, cookie };
}

function upload(ctx: Ctx, plantId: number, cookie: string, fields: Record<string, 'foto' | string | Uint8Array>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    if (value === 'foto') form.set(name, new File([JPEG], `${name}.jpg`, { type: 'image/jpeg' }));
    else if (value instanceof Uint8Array) form.set(name, new File([value], `${name}.bin`, { type: 'image/jpeg' }));
    else form.set(name, value);
  }
  return ctx.app.request(`/api/me/plants/${plantId}/diagnose`, { method: 'POST', headers: { cookie }, body: form });
}

const THREE = { inteira: 'foto', perto: 'foto', solo: 'foto' } as const;
const count = (ctx: Ctx, sql: string, ...p: unknown[]) => get<{ n: number }>(ctx.db, sql, ...p)!.n;

describe('área do cliente: enviar 3 fotos para avaliação da IA', () => {
  let ctx: Ctx;
  let ai: FakeEvaluator;
  beforeEach(() => {
    ai = new FakeEvaluator();
    ctx = setup(ai);
  });

  test('3 fotos boas: a IA avalia junto, e fotos, histórico, estado e espécie ficam guardados', async () => {
    const { plantId, cookie, customerId } = await customerWithPlant(ctx, '11987654321');
    ai.results.push(GOOD);
    const res = await upload(ctx, plantId, cookie, { ...THREE, observacao: 'as folhas estão amarelando' });
    const body = (await res.json()) as any;
    assert.equal(res.status, 201, JSON.stringify(body));
    assert.equal(body.ok, true);
    assert.equal(body.diagnosis.health, 'atencao');
    assert.equal(body.photoIds.length, 3);

    assert.equal(ai.inputs.length, 1, 'uma chamada só para as 3 fotos');
    assert.deepEqual(ai.inputs[0]!.photos.map((p) => p.role), ['planta inteira com o vaso', 'de perto, folha ou parte com problema', 'solo e base do vaso']);
    assert.equal(ai.inputs[0]!.note, 'as folhas estão amarelando');
    assert.match(ai.inputs[0]!.context, /Costela/);

    assert.equal(count(ctx, 'SELECT COUNT(*) AS n FROM plant_photos WHERE plant_id = ?', plantId), 3);
    const rec = get<{ title: string; health: string; source: string; photoId: number }>(
      ctx.db, `SELECT title, health, source, photo_id AS photoId FROM plant_records WHERE plant_id = ? AND kind = 'diagnostico'`, plantId,
    )!;
    assert.equal(rec.title, 'Excesso de rega');
    assert.equal(rec.source, 'ia');
    assert.ok(rec.photoId);
    const pl = get<{ health: string; toxicity: string; species: string }>(ctx.db, 'SELECT health, toxicity, species FROM plants WHERE id = ?', plantId)!;
    assert.deepEqual({ ...pl }, { health: 'atencao', toxicity: 'toxica', species: 'Costela-de-adão (Monstera deliciosa)' });
    assert.equal(count(ctx, 'SELECT COUNT(*) AS n FROM ai_runs WHERE contact_id IS NULL'), 1, 'o custo da IA é registrado');

    // Os arquivos existem no disco e o cliente enxerga a foto pela rota dele.
    for (const { mediaPath } of all<{ mediaPath: string }>(ctx.db, 'SELECT media_path AS mediaPath FROM plant_photos WHERE plant_id = ?', plantId)) {
      assert.ok(fs.existsSync(path.join(ctx.mediaDir, mediaPath)));
    }
    const first = (body.photoIds as number[])[0]!;
    const photo = await ctx.app.request(`/api/me/photos/${first}`, { headers: { cookie } });
    assert.equal(photo.status, 200);
    assert.equal(count(ctx, 'SELECT COUNT(*) AS n FROM customers WHERE id = ?', customerId), 1);
  });

  test('foto ruim: devolve o que melhorar e não grava nada', async () => {
    const { plantId, cookie } = await customerWithPlant(ctx, '11987654321');
    ai.results.push({ ...GOOD, fotos_boas: false, o_que_melhorar: 'A foto de perto ficou escura. Use luz natural.' });
    const res = await upload(ctx, plantId, cookie, THREE);
    const body = (await res.json()) as any;
    assert.equal(res.status, 200);
    assert.equal(body.ok, false);
    assert.equal(body.needsRetake, true);
    assert.match(body.feedback, /escura/);
    assert.equal(count(ctx, 'SELECT COUNT(*) AS n FROM plant_photos'), 0);
    assert.equal(count(ctx, `SELECT COUNT(*) AS n FROM plant_records WHERE kind = 'diagnostico'`), 0);
    assert.equal(count(ctx, 'SELECT COUNT(*) AS n FROM ai_runs'), 1, 'o custo da tentativa conta, o diagnóstico não');
    assert.deepEqual(fs.readdirSync(ctx.mediaDir), []);
  });

  test('"em análise" nunca vira "segura"', async () => {
    const { plantId, cookie } = await customerWithPlant(ctx, '11987654321');
    ai.results.push({ ...GOOD, estado: 'analise', toxicidade: 'segura', especie: null });
    const res = await upload(ctx, plantId, cookie, THREE);
    assert.equal(res.status, 201);
    assert.equal(((await res.json()) as any).diagnosis.toxicity, 'incerta');
    assert.equal(get<{ toxicity: string }>(ctx.db, 'SELECT toxicity FROM plants WHERE id = ?', plantId)!.toxicity, 'incerta');
  });

  test('exige sessão, assinatura ativa e pelo menos uma foto', async () => {
    const { plantId, cookie } = await customerWithPlant(ctx, '11987654321');
    const anon = await ctx.app.request(`/api/me/plants/${plantId}/diagnose`, { method: 'POST', body: new FormData() });
    assert.equal(anon.status, 401);
    const empty = await upload(ctx, plantId, cookie, { observacao: 'oi' });
    assert.equal(empty.status, 400);
    assert.equal(((await empty.json()) as any).error.code, 'sem_fotos');

    const other = setup(ai);
    const inactive = await customerWithPlant(other, '21987654321', false);
    const denied = await upload(other, inactive.plantId, inactive.cookie, THREE);
    assert.equal(denied.status, 403);
    assert.equal(ai.inputs.length, 0, 'sem assinatura a IA nem é chamada');
  });

  test('recusa arquivo que não é imagem e foto acima de 10 MB', async () => {
    const { plantId, cookie } = await customerWithPlant(ctx, '11987654321');
    const fake = await upload(ctx, plantId, cookie, { inteira: new TextEncoder().encode('<script>alert(1)</script>') });
    assert.equal(fake.status, 400);
    assert.equal(((await fake.json()) as any).error.code, 'foto_invalida');
    const big = new Uint8Array(10 * 1024 * 1024 + 1);
    big.set(JPEG);
    const huge = await upload(ctx, plantId, cookie, { inteira: big });
    assert.equal(huge.status, 413);
    assert.equal(ai.inputs.length, 0);
  });

  test('um cliente não avalia a planta de outro', async () => {
    const a = await customerWithPlant(ctx, '11987654321');
    const b = await customerWithPlant(ctx, '21987654321');
    const res = await upload(ctx, a.plantId, b.cookie, THREE);
    assert.equal(res.status, 404);
    assert.equal(ai.inputs.length, 0);
  });

  test('limite de 5 avaliações por dia', async () => {
    const { plantId, cookie } = await customerWithPlant(ctx, '11987654321');
    for (let i = 0; i < 5; i++) {
      ai.results.push(GOOD);
      assert.equal((await upload(ctx, plantId, cookie, THREE)).status, 201);
    }
    const sixth = await upload(ctx, plantId, cookie, THREE);
    assert.equal(sixth.status, 429);
    assert.equal(((await sixth.json()) as any).error.code, 'limite_de_avaliacoes');
  });

  test('sem IA ligada responde 503 e não grava nada', async () => {
    const noai = setup(new NoopAssistant());
    const { plantId, cookie } = await customerWithPlant(noai, '11987654321');
    const res = await upload(noai, plantId, cookie, THREE);
    assert.equal(res.status, 503);
    assert.equal(count(noai, 'SELECT COUNT(*) AS n FROM plant_photos'), 0);
  });

  test('IA que falha ou recusa: 502, nada gravado', async () => {
    const { plantId, cookie } = await customerWithPlant(ctx, '11987654321');
    ai.results.push(null);
    const res = await upload(ctx, plantId, cookie, THREE);
    assert.equal(res.status, 502);
    assert.equal(count(ctx, 'SELECT COUNT(*) AS n FROM plant_photos'), 0);
  });

  test('a equipe remove uma planta: some só o que é dela, e a foto do WhatsApp continua na conversa', async () => {
    const { customerId, plantId, cookie } = await customerWithPlant(ctx, '11987654321');
    ai.results.push(GOOD);
    assert.equal((await upload(ctx, plantId, cookie, THREE)).status, 201);
    const own = all<{ p: string }>(ctx.db, 'SELECT media_path AS p FROM plant_photos WHERE plant_id = ?', plantId).map((r) => r.p);

    const now = new Date().toISOString();
    const insert = (sql: string, ...p: unknown[]) => Number(run(ctx.db, sql, ...p).lastInsertRowid);
    const other = insert(
      `INSERT INTO plants (customer_id, nickname, light, pot_type, environment, created_at, updated_at) VALUES (?, 'Jiboia', 'meia_sombra', 'barro', 'fora', ?, ?)`,
      customerId, now, now,
    );
    for (const id of [plantId, other]) insert(`INSERT INTO reminders (plant_id, type, next_date, frequency_days, created_at) VALUES (?, 'rega', '2026-12-30', 7, ?)`, id, now);

    // Uma foto que veio pelo WhatsApp e também está na ficha, com o diagnóstico dela.
    const contact = insert(`INSERT INTO wa_contacts (phone, customer_id, created_at) VALUES ('5511987654321', ?, ?)`, customerId, now);
    const fromChat = `${contact}/foto.jpg`;
    fs.mkdirSync(path.join(ctx.mediaDir, String(contact)), { recursive: true });
    fs.writeFileSync(path.join(ctx.mediaDir, fromChat), JPEG);
    insert(`INSERT INTO wa_messages (contact_id, direction, author, type, media_path, status, created_at) VALUES (?, 'in', 'cliente', 'image', ?, 'recebida', ?)`, contact, fromChat, now);
    insert('INSERT INTO plant_photos (plant_id, media_path, created_at) VALUES (?, ?, ?)', plantId, fromChat, now);
    insert(
      `INSERT INTO wa_diagnoses (contact_id, plant_id, health, toxicity, title, media_paths, created_at) VALUES (?, ?, 'atencao', 'incerta', 'Rega', ?, ?)`,
      contact, plantId, JSON.stringify([fromChat]), now,
    );

    // Nem sem login nem o próprio cliente: só a equipe remove.
    assert.equal((await json(ctx, 'DELETE', `/api/plants/${plantId}`)).status, 401);
    assert.equal((await json(ctx, 'DELETE', `/api/plants/${plantId}`, undefined, cookie)).status, 401);

    run(ctx.db, 'INSERT INTO staff_users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)', 'equipe@teste.local', 'Equipe', await hashPassword('senha-de-teste-1'), now);
    const login = await json(ctx, 'POST', '/api/auth/login', { email: 'equipe@teste.local', password: 'senha-de-teste-1' });
    assert.equal(login.status, 200, JSON.stringify(login.json));
    const staff = login.res.headers.get('set-cookie')!.split(';')[0]!;

    assert.equal((await json(ctx, 'DELETE', `/api/plants/${plantId}`, undefined, staff)).status, 200);

    for (const table of ['reminders', 'plant_photos', 'plant_records']) {
      assert.equal(count(ctx, `SELECT COUNT(*) AS n FROM ${table} WHERE plant_id = ?`, plantId), 0, table);
    }
    assert.equal(count(ctx, 'SELECT COUNT(*) AS n FROM wa_diagnoses'), 0, 'o diagnóstico não fica solto para a próxima planta');
    assert.equal(count(ctx, 'SELECT COUNT(*) AS n FROM plants WHERE id = ?', other), 1);
    assert.equal(count(ctx, 'SELECT COUNT(*) AS n FROM reminders WHERE plant_id = ?', other), 1);
    assert.equal(own.length, 3);
    for (const p of own) assert.ok(!fs.existsSync(path.join(ctx.mediaDir, p)), 'foto da ficha sai do disco');
    assert.ok(fs.existsSync(path.join(ctx.mediaDir, fromChat)), 'foto da conversa fica');
    assert.equal(count(ctx, 'SELECT COUNT(*) AS n FROM wa_messages WHERE contact_id = ?', contact), 1);
    assert.equal((await json(ctx, 'DELETE', `/api/plants/${plantId}`, undefined, staff)).status, 404);
  });
});
