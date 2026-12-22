import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, test } from 'node:test';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { all, get, openDb, run, type DB } from '../src/db.ts';
import { hashPassword } from '../src/lib/password.ts';
import { KeyedQueue } from '../src/lib/queue.ts';
import type { Assistant, AssistantResult, AssistantTurn } from '../src/services/assistant.ts';
import { TOOL_DEFINITIONS, contactSnapshot, createToolExecutor, type ToolExecutor } from '../src/services/assistantTools.ts';
import { DisabledGoogleAuth } from '../src/services/google.ts';
import { runFollowUps } from '../src/services/followups.ts';
import { runDayAlerts } from '../src/services/dayAlerts.ts';
import { runWaterReminders } from '../src/services/waterReminders.ts';
import { addDays, todayISO } from '../src/lib/dates.ts';
import { FixedWeather } from '../src/services/weather.ts';
import { runWeeklyNotices } from '../src/services/notices.ts';
import { NoopWhatsAppService, WhatsAppApiError } from '../src/services/whatsapp.ts';

const SECRET = 'segredo-do-app';
const VERIFY = 'token-de-verificacao';
const STAFF = { email: 'equipe@teste.local', password: 'senha-de-teste-123' };
const PHONE = '5511987654321';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'plantabem-wa-'));
after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

type Step = (turn: AssistantTurn, tools: ToolExecutor) => Promise<string | null>;

/** Claude falso: cada chamada consome um passo do roteiro, que pode usar as ferramentas. */
class FakeAssistant implements Assistant {
  async evaluate(): Promise<never> {
    throw new Error('o roteiro do WhatsApp não usa a avaliação por fotos');
  }
  steps: Step[] = [];
  turns: AssistantTurn[] = [];
  toolResults: { name: string; ok: boolean; content: any }[] = [];

  async respond(turn: AssistantTurn, tools: ToolExecutor): Promise<AssistantResult> {
    this.turns.push(turn);
    const step = this.steps.shift();
    assert.ok(step, 'o assistente foi chamado mais vezes do que o roteiro previa');
    const spy: ToolExecutor = async (name, input) => {
      const out = await tools(name, input);
      this.toolResults.push({ name, ok: out.ok, content: JSON.parse(out.content) });
      return out;
    };
    const text = await step(turn, spy);
    return {
      text,
      usage: [{ model: 'claude-opus-5-5', inputTokens: 1000, outputTokens: 200, cacheReadTokens: 3000, cacheWriteTokens: 0 }],
    };
  }
}

function setup() {
  const db = openDb(':memory:');
  const mediaDir = fs.mkdtempSync(path.join(tmpRoot, 'media-'));
  const base = loadConfig({});
  const config = {
    ...base,
    dbPath: ':memory:',
    webOrigin: 'http://localhost:5173',
    siteUrl: 'https://plantabem.exemplo',
    paymentLink: 'https://pagamento.exemplo/teste',
    mediaDir,
    whatsapp: { ...base.whatsapp, appSecret: SECRET, verifyToken: VERIFY },
  };
  const whatsapp = new NoopWhatsAppService({ quiet: true });
  const assistant = new FakeAssistant();
  const queue = new KeyedQueue();
  const services = {
    whatsapp,
    assistant,
    payment: { createCheckout: async () => ({ url: 'https://pagamento.exemplo/teste' }) },
    google: new DisabledGoogleAuth(),
  };
  const app = createApp({ db, config, services, queue });
  return { db, app, whatsapp, assistant, queue, mediaDir, services };
}

type Ctx = ReturnType<typeof setup>;

let seq = 0;
const msg = {
  text: (body: string, from = PHONE) => ({ from, id: `wamid.T${++seq}`, timestamp: '1', type: 'text', text: { body } }),
  image: (mediaId: string, caption?: string, from = PHONE) => ({
    from,
    id: `wamid.I${++seq}`,
    timestamp: '1',
    type: 'image',
    image: { id: mediaId, mime_type: 'image/jpeg', caption },
  }),
  button: (id: string, title: string, from = PHONE) => ({
    from,
    id: `wamid.B${++seq}`,
    timestamp: '1',
    type: 'interactive',
    interactive: { type: 'button_reply', button_reply: { id, title } },
  }),
};

function envelope(messages: object[], statuses: object[] = []) {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'WABA',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { phone_number_id: '123' },
              contacts: [{ wa_id: PHONE, profile: { name: 'Maria' } }],
              messages,
              statuses,
            },
          },
        ],
      },
    ],
  };
}

const sign = (raw: string, secret = SECRET) => `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}`;

async function webhook(ctx: Ctx, payload: object, signature?: string | null) {
  const raw = JSON.stringify(payload);
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (signature !== null) headers['x-hub-signature-256'] = signature ?? sign(raw);
  const res = await ctx.app.request('/api/webhooks/whatsapp', { method: 'POST', headers, body: raw });
  await ctx.queue.onIdle();
  return res;
}

const send = (ctx: Ctx, ...messages: object[]) => webhook(ctx, envelope(messages));

async function staffCookie(ctx: Ctx) {
  run(
    ctx.db,
    'INSERT INTO staff_users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)',
    STAFF.email,
    'Sócia',
    await hashPassword(STAFF.password),
    new Date().toISOString(),
  );
  const res = await ctx.app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(STAFF),
  });
  assert.equal(res.status, 200);
  return (res.headers.get('set-cookie') ?? '').split(';')[0]!;
}

const count = (db: DB, sql: string, ...params: unknown[]) => get<{ n: number }>(db, sql, ...params)!.n;
const contactOf = (db: DB, phone = PHONE) =>
  get<{ id: number; customerId: number | null; consentAt: string | null; stage: string; needsHuman: number; freeDiagnosisAt: string | null }>(
    db,
    `SELECT id, customer_id AS customerId, consent_at AS consentAt, stage, needs_human AS needsHuman,
            free_diagnosis_at AS freeDiagnosisAt FROM wa_contacts WHERE phone = ?`,
    phone,
  );

/** Leva um contato até ter consentimento (um passo do roteiro consumido). */
async function consented(ctx: Ctx, from = PHONE) {
  ctx.assistant.steps.push(async () => 'Oi! Sou a IA da Plantabem. Me manda a foto da planta?');
  await send(ctx, msg.text('Oi', from));
  await send(ctx, msg.button('lgpd_aceito', 'Aceito', from));
}

/** Cria um cliente ativo do plano vaso ligado ao contato (atalho para testes das ferramentas). */
function linkedCustomer(db: DB, phone: string, plan = 'vaso') {
  const now = new Date().toISOString();
  const customerId = Number(
    run(
      db,
      `INSERT INTO customers (name, whatsapp, city, plan, cycle, notice_day, status, lgpd_consent, lgpd_consent_at, created_at, updated_at)
       VALUES ('Cliente', ?, 'São Paulo', ?, 'mensal', 'seg', 'ativo', 1, ?, ?, ?)`,
      phone.slice(2), plan, now, now, now,
    ).lastInsertRowid,
  );
  const contactId = Number(
    run(
      db,
      `INSERT INTO wa_contacts (phone, customer_id, stage, consent_at, last_inbound_at, created_at) VALUES (?, ?, 'cliente', ?, ?, ?)`,
      phone, customerId, now, now, now,
    ).lastInsertRowid,
  );
  return { customerId, contactId };
}

function addPlant(db: DB, customerId: number, nickname: string) {
  const now = new Date().toISOString();
  return Number(
    run(
      db,
      `INSERT INTO plants (customer_id, nickname, light, pot_type, environment, created_at, updated_at)
       VALUES (?, ?, 'sombra', 'plástico', 'dentro', ?, ?)`,
      customerId, nickname, now, now,
    ).lastInsertRowid,
  );
}

describe('webhook do WhatsApp', () => {
  let ctx: Ctx;
  beforeEach(() => (ctx = setup()));

  test('verificação: token certo devolve o desafio; errado é recusado', async () => {
    const ok = await ctx.app.request(`/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=4242`);
    assert.equal(ok.status, 200);
    assert.equal(await ok.text(), '4242');

    const bad = await ctx.app.request('/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=outro&hub.challenge=4242');
    assert.equal(bad.status, 403);
  });

  test('assinatura HMAC inválida ou ausente responde 401 e não grava nada', async () => {
    const payload = envelope([msg.text('Oi')]);
    assert.equal((await webhook(ctx, payload, sign(JSON.stringify(payload), 'outro-segredo'))).status, 401);
    assert.equal((await webhook(ctx, payload, null)).status, 401);
    assert.equal(count(ctx.db, 'SELECT COUNT(*) AS n FROM wa_messages'), 0);
    assert.equal(ctx.whatsapp.sent.length, 0);
  });

  test('a mesma mensagem reenviada pela Meta é gravada e respondida uma vez só', async () => {
    const m = msg.text('Oi');
    assert.equal((await send(ctx, m)).status, 200);
    assert.equal((await send(ctx, m)).status, 200);
    assert.equal(count(ctx.db, `SELECT COUNT(*) AS n FROM wa_messages WHERE direction = 'in'`), 1);
    // Sem consentimento: a resposta é o pedido de aceite, uma vez.
    assert.equal(ctx.whatsapp.sent.length, 1);
    assert.equal(ctx.whatsapp.sent[0]!.kind, 'buttons');
    assert.equal(ctx.assistant.turns.length, 0, 'nada vai para a IA antes do aceite');
  });

  test('status de entrega atualiza a mensagem enviada sem voltar atrás', async () => {
    const contactId = linkedCustomer(ctx.db, PHONE).contactId;
    run(
      ctx.db,
      `INSERT INTO wa_messages (contact_id, wa_message_id, direction, author, type, body, status, created_at)
       VALUES (?, 'wamid.OUT1', 'out', 'ia', 'text', 'oi', 'enviada', ?)`,
      contactId,
      new Date().toISOString(),
    );
    await webhook(ctx, envelope([], [{ id: 'wamid.OUT1', status: 'read' }]));
    await webhook(ctx, envelope([], [{ id: 'wamid.OUT1', status: 'delivered' }]));
    assert.equal(get<{ s: string }>(ctx.db, `SELECT status AS s FROM wa_messages WHERE wa_message_id = 'wamid.OUT1'`)!.s, 'lida');
  });
});

describe('conversa com a IA (Claude falso)', () => {
  let ctx: Ctx;
  beforeEach(() => (ctx = setup()));

  test('o fluxo: aceite → foto → diagnóstico grátis → cidade → próximos 3 dias e oferta → plano e link', async () => {
    const { assistant, whatsapp, db } = ctx;
    ctx.whatsapp.media.set('MEDIA1', { bytes: JPEG, mimeType: 'image/jpeg' });

    // 1. Primeiro contato: pedido de consentimento com botões e link da privacidade.
    await send(ctx, msg.text('Oi, minha planta está morrendo'));
    const contact0 = contactOf(db)!;
    assert.equal(contact0.stage, 'novo');
    assert.equal(contact0.consentAt, null);
    const prompt = whatsapp.sent.at(-1)!;
    assert.equal(prompt.kind, 'buttons');
    assert.ok(prompt.kind === 'buttons' && prompt.text.includes('https://plantabem.exemplo/privacidade'));
    assert.match(prompt.kind === 'buttons' ? prompt.text : '', /inteligência artificial/);

    // 2. Toca em "Aceito": consentimento gravado e a IA pede a foto (nada de perguntas antes).
    assistant.steps.push(async (turn) => {
      assert.match(turn.context, /"consentimento_lgpd": true/);
      assert.match(turn.context, /"proxima_etapa": "foto"/);
      return 'Obrigada! Sou uma IA. Me manda uma foto da planta inteira, com o vaso?';
    });
    await send(ctx, msg.button('lgpd_aceito', 'Aceito'));
    assert.ok(contactOf(db)!.consentAt);

    // 3. A foto chega: diagnóstico grátis na hora, ainda sem cadastro, e a IA pede só a cidade.
    assistant.steps.push(async (turn, tools) => {
      assert.match(turn.context, /"proxima_etapa": "diagnostico"/);
      assert.equal(turn.message.images.length, 1, 'a foto chega em base64');
      assert.equal(turn.message.images[0]!.mediaType, 'image/jpeg');
      assert.equal(Buffer.from(turn.message.images[0]!.base64, 'base64').length, JPEG.length);
      const d = await tools('registrar_diagnostico', {
        planta_id: null, estado: 'atencao', toxicidade: 'incerta', titulo: 'Excesso de rega', orientacao: 'Espere a terra secar.',
      });
      assert.ok(d.ok, d.content);
      return 'É uma costela-de-adão com excesso de rega: espere a terra secar. Em que cidade você mora? Assim monto os próximos dias com a previsão do tempo.';
    });
    await send(ctx, msg.image('MEDIA1', 'minha costela, fica na sala perto da janela'));
    assert.ok(contactOf(db)!.freeDiagnosisAt);
    assert.equal(count(db, 'SELECT COUNT(*) AS n FROM customers'), 0, 'sem cadastro até aqui');

    // 4. Só a cidade: cadastro (nome do perfil, sem e-mail), planta com o diagnóstico grátis e a rotina.
    assistant.steps.push(async (turn, tools) => {
      assert.match(turn.context, /"proxima_etapa": "cadastro"/);
      assert.match(turn.context, /"nome_no_whatsapp": "Maria"/);
      const c = await tools('cadastrar_cliente', { nome: 'Maria', cidade: 'Campinas, SP', email: null });
      assert.ok(c.ok, c.content);
      const p = await tools('cadastrar_planta', {
        apelido: 'Costela da sala',
        especie: 'Costela-de-adão (Monstera deliciosa)',
        luz: 'meia_sombra',
        ambiente: 'dentro',
        vaso: 'plástico com furo',
        lugar: 'sala, perto da janela',
        usar_foto_atual: false,
        usar_diagnostico_gratis: true,
      });
      assert.ok(p.ok, p.content);
      const plantaId = JSON.parse(p.content).planta_id as number;
      const r = await tools('definir_cuidados', {
        planta_id: plantaId, rega_a_cada_dias: 7, adubacao_a_cada_dias: 30, revisao_a_cada_dias: null,
        rega_proxima_em_dias: 2, adubacao_proxima_em_dias: null,
      });
      assert.ok(r.ok, r.content);
      return 'Pronto! Os cuidados dos próximos dias vêm a seguir.';
    });
    await send(ctx, msg.text('Campinas, SP'));
    const customer = get<{ id: number; source: string; status: string; whatsapp: string; plan: string; email: string | null; consent: string }>(
      db,
      'SELECT id, source, status, whatsapp, plan, email, lgpd_consent_at AS consent FROM customers',
    )!;
    assert.equal(customer.source, 'whatsapp');
    assert.equal(customer.status, 'aguardando_pagamento');
    assert.equal(customer.whatsapp, '11987654321');
    assert.equal(customer.plan, 'vaso');
    assert.equal(customer.email, null, 'o e-mail fica para depois do pagamento');
    assert.equal(customer.consent, contactOf(db)!.consentAt);
    assert.equal(contactOf(db)!.customerId, customer.id);

    // Logo depois da resposta da IA, o sistema manda os próximos dias, sempre no mesmo formato.
    // No teste grátis são só 3 dias; a semana completa é o que se assina.
    const week = whatsapp.sent.at(-2) as { kind: string; text: string };
    assert.equal(week.kind, 'text');
    assert.match(week.text, /^\*Os próximos 3 dias da Costela da sala\* 🌿/);
    assert.equal(week.text.match(/^\*(Domingo|Segunda|Terça|Quarta|Quinta|Sexta|Sábado)/gm)?.length, 3, 'um dia por linha');
    assert.match(week.text, /^💧 Regar se a terra estiver seca \(até a água sair pelo furo do vaso\)$/m);
    assert.match(week.text, /^Nada a fazer$/m);
    assert.match(week.text, /https:\/\/plantabem\.exemplo\/minha-area/);
    assert.doesNotMatch(week.text, /para quem assina/, 'a oferta vai em mensagem separada, com botões');
    const offer = whatsapp.sent.at(-1) as { kind: string; text: string; buttons: { id: string; title: string }[] };
    assert.equal(offer.kind, 'buttons');
    assert.match(offer.text, /\*Vaso\*: R\$ 19,90 por mês, cadastra até 5 plantas/);
    assert.match(offer.text, /\*Varanda\*: R\$ 34,90 por mês, cadastra até 15 plantas/);
    assert.match(offer.text, /\*Jardim\*: R\$ 59,90 por mês, cadastra até 40 plantas/);
    assert.deepEqual(offer.buttons.map((b) => b.id), ['plano_vaso', 'plano_varanda', 'plano_jardim']);
    assert.ok(offer.buttons.every((b) => b.title.length <= 20), 'título de botão: até 20 caracteres');
    assert.ok(get<{ at: string | null }>(db, 'SELECT offer_sent_at AS at FROM wa_contacts')!.at, 'oferta registrada no funil');

    const plant = get<{ id: number; location: string; health: string }>(db, 'SELECT id, location, health FROM plants')!;
    assert.equal(plant.location, 'sala, perto da janela');
    assert.equal(plant.health, 'atencao');
    const photo = get<{ mediaPath: string }>(db, 'SELECT media_path AS mediaPath FROM plant_photos WHERE plant_id = ?', plant.id)!;
    assert.ok(fs.existsSync(path.join(ctx.mediaDir, photo.mediaPath)), 'foto salva em disco');
    assert.equal(count(db, `SELECT COUNT(*) AS n FROM plant_records WHERE plant_id = ? AND kind = 'cadastro'`, plant.id), 1);
    assert.equal(count(db, `SELECT COUNT(*) AS n FROM plant_records WHERE plant_id = ? AND kind = 'diagnostico'`, plant.id), 1);
    assert.equal(count(db, 'SELECT COUNT(*) AS n FROM reminders WHERE plant_id = ?', plant.id), 2);
    assert.ok(contactOf(db)!.freeDiagnosisAt);

    // 5. Plano escolhido no fim, e o link de pagamento.
    assistant.steps.push(async (turn, tools) => {
      assert.match(turn.context, /"proxima_etapa": "plano"/);
      const r = await tools('escolher_plano', { plano: 'varanda', ciclo: 'anual' });
      assert.ok(r.ok, r.content);
      const link = await tools('link_pagamento', {});
      assert.equal(JSON.parse(link.content).link, 'https://pagamento.exemplo/teste');
      return 'Pronto! Pague aqui: https://pagamento.exemplo/teste';
    });
    await send(ctx, msg.text('Quero o Varanda anual'));
    const chosen = get<{ plan: string; cycle: string }>(db, 'SELECT plan, cycle FROM customers')!;
    assert.deepEqual({ ...chosen }, { plan: 'varanda', cycle: 'anual' });

    // Respostas da IA gravadas e enviadas; custo registrado por chamada.
    assert.equal(count(db, `SELECT COUNT(*) AS n FROM wa_messages WHERE direction = 'out' AND author = 'ia'`), 7);
    assert.equal(count(db, 'SELECT COUNT(*) AS n FROM ai_runs'), 4);
    assert.equal(count(db, `SELECT COUNT(*) AS n FROM wa_messages WHERE direction = 'in' AND processed_at IS NULL`), 0);
    assert.equal(whatsapp.read.length, 5, 'mensagens marcadas como lidas');
    assert.equal(assistant.steps.length, 0);

    // Histórico: a IA vê as mensagens anteriores.
    const lastTurn = assistant.turns.at(-1)!;
    assert.ok(lastTurn.history.some((h) => h.role === 'assistant' && h.text.includes('excesso de rega')));
  });

  test('várias plantas com rotina na mesma rodada geram uma mensagem de semana só; sem previsão, a mensagem diz', async () => {
    const { db, assistant, whatsapp } = ctx;
    const { customerId } = linkedCustomer(db, PHONE);
    const a = addPlant(db, customerId, 'Costela');
    const b = addPlant(db, customerId, 'Jiboia');
    assistant.steps.push(async (_turn, tools) => {
      for (const id of [a, b]) {
        const r = await tools('definir_cuidados', {
          planta_id: id, rega_a_cada_dias: 5, adubacao_a_cada_dias: null, revisao_a_cada_dias: null,
          rega_proxima_em_dias: 0, adubacao_proxima_em_dias: null,
        });
        assert.ok(r.ok, r.content);
      }
      return 'Rotinas definidas! Os cuidados dos próximos dias vêm a seguir.';
    });
    const before = whatsapp.sent.length;
    await send(ctx, msg.text('Define a rotina das duas?'));
    const out = whatsapp.sent.slice(before) as { kind: string; text: string }[];
    assert.equal(out.length, 2, 'a resposta da IA e uma mensagem de semana');
    const week = out[1]!.text;
    assert.match(week, /^\*A semana das suas plantas\* 🌿/, 'assinante recebe os 7 dias');
    assert.match(week, /^💧 Regar se a terra estiver seca: Costela e Jiboia/m);
    assert.match(week, /Não consegui a previsão do tempo de São Paulo agora/);
    assert.doesNotMatch(week, /Quer assinar/, 'assinante não recebe oferta');
  });

  test('toque num botão de plano grava o plano e manda o link, sem chamar a IA', async () => {
    const { customerId } = linkedCustomer(ctx.db, PHONE);
    addPlant(ctx.db, customerId, 'Costela');
    run(ctx.db, `UPDATE customers SET status = 'aguardando_pagamento' WHERE id = ?`, customerId);
    const before = ctx.whatsapp.sent.length;
    await send(ctx, msg.button('plano_varanda', 'Varanda · R$ 34,90'));
    const out = ctx.whatsapp.sent.slice(before) as { kind: string; text: string }[];
    assert.equal(out.length, 1);
    assert.match(out[0]!.text, /^\*Plano Varanda\*\n• R\$ 34,90 por mês\n• até 15 plantas\n• sem fidelidade\n\nPara assinar:\nhttps:\/\/pagamento\.exemplo\/teste$/);
    const c = get<{ plan: string; cycle: string }>(ctx.db, 'SELECT plan, cycle FROM customers WHERE id = ?', customerId)!;
    assert.deepEqual({ ...c }, { plan: 'varanda', cycle: 'mensal' });
    assert.equal(ctx.assistant.turns.length, 0, 'a IA não foi chamada');
    assert.equal(count(ctx.db, 'SELECT COUNT(*) AS n FROM ai_runs'), 0);
  });

  test('o cliente pode trocar o nome sugerido da planta', async () => {
    const { customerId, contactId } = linkedCustomer(ctx.db, '5511933333333');
    const plantId = addPlant(ctx.db, customerId, 'Costela');
    const tools = createToolExecutor({ db: ctx.db, payment: ctx.services.payment, contactId, inbound: null });
    const ok = await tools('renomear_planta', { planta_id: plantId, apelido: '  Rosinha  ' });
    assert.ok(ok.ok, ok.content);
    assert.equal(JSON.parse(ok.content).apelido_anterior, 'Costela');
    assert.equal(get<{ n: string }>(ctx.db, 'SELECT nickname AS n FROM plants WHERE id = ?', plantId)!.n, 'Rosinha');
    const empty = await tools('renomear_planta', { planta_id: plantId, apelido: '   ' });
    assert.equal(empty.ok, false, 'nome vazio é recusado');
    assert.equal(get<{ n: string }>(ctx.db, 'SELECT nickname AS n FROM plants WHERE id = ?', plantId)!.n, 'Rosinha');
  });

  test('o servidor garante a ordem do teste grátis', async () => {
    await consented(ctx);
    const contactId = contactOf(ctx.db)!.id;
    const photo = { waMessageId: null, mediaPath: `${contactId}/foto.jpg`, mediaPaths: [`${contactId}/foto.jpg`] };
    const withPhoto = createToolExecutor({ db: ctx.db, payment: ctx.services.payment, contactId, inbound: photo });
    const noPhoto = createToolExecutor({ db: ctx.db, payment: ctx.services.payment, contactId, inbound: null });
    const erro = (r: { content: string }) => JSON.parse(r.content).erro as string;
    const step = () => contactSnapshot(ctx.db, contactId).proxima_etapa;
    const plant = { especie: null, luz: 'sombra', ambiente: 'dentro', vaso: 'barro', lugar: 'sala', usar_foto_atual: true, usar_diagnostico_gratis: false };
    const diag = { estado: 'bem', toxicidade: 'incerta', titulo: 'Tudo bem', orientacao: 'Siga assim.' };

    // Foto primeiro: o diagnóstico grátis vem antes do cadastro, mas só com foto.
    assert.equal(step(), 'foto');
    assert.match(erro(await noPhoto('registrar_diagnostico', { planta_id: null, ...diag })), /foto/);
    assert.ok((await withPhoto('registrar_diagnostico', { planta_id: null, ...diag })).ok);
    assert.equal(step(), 'cadastro');
    // O grátis vale uma vez só.
    assert.match(erro(await withPhoto('registrar_diagnostico', { planta_id: null, ...diag })), /grátis/);
    // Cadastro sem e-mail (fica para depois do pagamento); se vier, tem de ser válido.
    assert.match(erro(await noPhoto('cadastrar_cliente', { nome: 'Maria', cidade: 'Campinas, SP', email: 'maria@' })), /E-mail inválido/);
    assert.ok((await noPhoto('cadastrar_cliente', { nome: 'Maria', cidade: 'Campinas, SP', email: null })).ok);
    assert.equal(step(), 'planta');
    assert.match(erro(await noPhoto('informar_email', { email: 'x' })), /E-mail inválido/);
    assert.ok((await noPhoto('informar_email', { email: 'Maria@Exemplo.com' })).ok);
    assert.equal(get<{ email: string }>(ctx.db, 'SELECT email FROM customers')!.email, 'maria@exemplo.com');

    const p = await noPhoto('cadastrar_planta', { apelido: 'Costela', ...plant, usar_foto_atual: false, usar_diagnostico_gratis: true });
    assert.ok(p.ok, p.content);
    const plantaId = JSON.parse(p.content).planta_id as number;
    assert.equal(count(ctx.db, `SELECT COUNT(*) AS n FROM plant_records WHERE plant_id = ? AND kind = 'diagnostico'`, plantaId), 1, 'o diagnóstico grátis entra na ficha');
    assert.equal(step(), 'plano');
    // O teste grátis cobre 1 planta.
    assert.match(erro(await withPhoto('cadastrar_planta', { apelido: 'Outra', ...plant })), /1 planta/);

    assert.ok((await noPhoto('escolher_plano', { plano: 'jardim', ciclo: 'mensal' })).ok);
    run(ctx.db, `UPDATE customers SET status = 'ativo'`);
    assert.equal(step(), 'cliente');
    assert.match(erro(await noPhoto('escolher_plano', { plano: 'vaso', ciclo: 'mensal' })), /ativa/);
    // Assinante cadastra mais plantas, até o limite do plano.
    assert.ok((await withPhoto('cadastrar_planta', { apelido: 'Outra', ...plant })).ok);
  });

  test('o limite de plantas do plano é respeitado', async () => {
    const { customerId, contactId } = linkedCustomer(ctx.db, PHONE, 'vaso');
    for (let i = 1; i <= 5; i++) addPlant(ctx.db, customerId, `Planta ${i}`);
    const tools = createToolExecutor({ db: ctx.db, payment: ctx.services.payment, contactId, inbound: null });
    const r = await tools('cadastrar_planta', {
      apelido: 'Sexta',
      especie: null,
      luz: 'sombra',
      ambiente: 'dentro',
      vaso: 'barro',
      lugar: null,
      usar_foto_atual: false,
      usar_diagnostico_gratis: false,
    });
    assert.equal(r.ok, false);
    assert.match(JSON.parse(r.content).erro, /Vaso.*5.*Varanda/s);
    assert.equal(count(ctx.db, 'SELECT COUNT(*) AS n FROM plants WHERE customer_id = ?', customerId), 5);

    // Sem cadastro, nem dá para cadastrar planta.
    const stranger = Number(
      run(ctx.db, `INSERT INTO wa_contacts (phone, consent_at, created_at) VALUES ('5521900000000', ?, ?)`, 'x', 'x').lastInsertRowid,
    );
    const r2 = await createToolExecutor({ db: ctx.db, payment: ctx.services.payment, contactId: stranger, inbound: null })(
      'cadastrar_planta',
      { apelido: 'X', especie: null, luz: 'sombra', ambiente: 'dentro', vaso: 'barro', lugar: null, usar_foto_atual: false, usar_diagnostico_gratis: false },
    );
    assert.equal(r2.ok, false);
  });

  test('as ferramentas não alcançam a planta de outro cliente', async () => {
    const a = linkedCustomer(ctx.db, '5511911111111');
    const b = linkedCustomer(ctx.db, '5511922222222');
    const plantB = addPlant(ctx.db, b.customerId, 'Planta da B');
    const tools = createToolExecutor({ db: ctx.db, payment: ctx.services.payment, contactId: a.contactId, inbound: null });

    for (const [name, input] of [
      ['ficha_planta', { planta_id: plantB }],
      ['marcar_feito', { planta_id: plantB, cuidado: 'rega', observacao: null }],
      ['renomear_planta', { planta_id: plantB, apelido: 'Minha agora' }],
      ['registrar_diagnostico', { planta_id: plantB, estado: 'bem', toxicidade: 'segura', titulo: 't', orientacao: 'o' }],
    ] as const) {
      const r = await tools(name, input);
      assert.equal(r.ok, false, `${name} não pode ver a planta de outro cliente`);
      assert.match(JSON.parse(r.content).erro, /não encontrada/);
    }
    // Nenhum id de cliente/contato aparece nas entradas das ferramentas.
    for (const def of TOOL_DEFINITIONS) {
      const props = Object.keys((def.input_schema.properties ?? {}) as object);
      assert.ok(!props.some((p) => /contact|contato|customer|cliente_id/.test(p)), `${def.name} aceita id de contato/cliente`);
      assert.equal(def.strict, true);
      assert.equal(def.input_schema.additionalProperties, false);
    }
    assert.equal(count(ctx.db, 'SELECT COUNT(*) AS n FROM plant_records'), 0);
  });

  test('encaminhar_socia cala a IA até a equipe devolver a conversa', async () => {
    await consented(ctx);
    ctx.assistant.steps.push(async (_t, tools) => {
      await tools('encaminhar_socia', { motivo: 'gato mastigou a folha' });
      return 'Procure um veterinário agora. Uma das sócias continua com você.';
    });
    await send(ctx, msg.text('meu gato mordeu a planta!'));
    assert.equal(contactOf(ctx.db)!.needsHuman, 1);

    const outBefore = count(ctx.db, `SELECT COUNT(*) AS n FROM wa_messages WHERE direction = 'out'`);
    const turnsBefore = ctx.assistant.turns.length;
    await send(ctx, msg.text('e agora?'));
    assert.equal(ctx.assistant.turns.length, turnsBefore, 'a IA não é chamada');
    assert.equal(count(ctx.db, `SELECT COUNT(*) AS n FROM wa_messages WHERE direction = 'out'`), outBefore, 'nada é enviado');

    // A sócia vê na lista "precisa de pessoa", responde e devolve a conversa.
    const cookie = await staffCookie(ctx);
    const list = (await (await ctx.app.request('/api/whatsapp/contacts?needsHuman=1', { headers: { cookie } })).json()) as any;
    assert.equal(list.items.length, 1);
    assert.equal(list.items[0].handoffReason, 'gato mastigou a folha');
    const id = list.items[0].id;

    const reply = await ctx.app.request(`/api/whatsapp/contacts/${id}/reply`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Oi, aqui é a Ana. Como está o gato?' }),
    });
    assert.equal(reply.status, 201);
    assert.equal(ctx.whatsapp.sent.at(-1)!.kind === 'text' && ctx.whatsapp.sent.at(-1)!.text, 'Oi, aqui é a Ana. Como está o gato?');
    assert.equal(count(ctx.db, `SELECT COUNT(*) AS n FROM wa_messages WHERE author = 'equipe' AND staff_user_id IS NOT NULL`), 1);

    const conv = (await (await ctx.app.request(`/api/whatsapp/contacts/${id}/messages`, { headers: { cookie } })).json()) as any;
    assert.equal(conv.messages.at(-1).author, 'equipe');

    assert.equal((await ctx.app.request(`/api/whatsapp/contacts/${id}/handback`, { method: 'POST', headers: { cookie } })).status, 200);
    ctx.assistant.steps.push(async () => 'Voltei! Como posso ajudar?');
    await send(ctx, msg.text('ele está bem, obrigada'));
    assert.equal(ctx.assistant.turns.length, turnsBefore + 1);
    // Sem sessão da equipe, as rotas de conversa são fechadas.
    assert.equal((await ctx.app.request('/api/whatsapp/contacts')).status, 401);
  });

  test('a exclusão LGPD do cliente apaga mensagens, fotos e arquivos', async () => {
    ctx.whatsapp.media.set('MEDIA9', { bytes: JPEG, mimeType: 'image/jpeg' });
    await consented(ctx);
    ctx.assistant.steps.push(async (_t, tools) => {
      await tools('cadastrar_cliente', { nome: 'Maria', cidade: 'Campinas', email: 'maria@exemplo.com' });
      const p = await tools('cadastrar_planta', {
        apelido: 'Lírio',
        especie: null,
        luz: 'sombra',
        ambiente: 'dentro',
        vaso: 'cerâmica',
        lugar: 'quarto',
        usar_foto_atual: true,
        usar_diagnostico_gratis: false,
      });
      const plantaId = JSON.parse(p.content).planta_id as number;
      const d = await tools('registrar_diagnostico', { planta_id: plantaId, estado: 'analise', toxicidade: 'segura', titulo: 'Em análise', orientacao: 'Mande outra foto.' });
      assert.ok(d.ok, d.content);
      return 'Cadastrei!';
    });
    await send(ctx, msg.image('MEDIA9', 'meu lírio'));

    const contact = contactOf(ctx.db)!;
    const contactDir = path.join(ctx.mediaDir, String(contact.id));
    assert.ok(fs.readdirSync(contactDir).length > 0);
    assert.equal(count(ctx.db, 'SELECT COUNT(*) AS n FROM plant_photos'), 1);
    // "em análise" nunca fica registrado como "segura".
    assert.equal(get<{ t: string }>(ctx.db, 'SELECT toxicity AS t FROM plants')!.t, 'incerta');

    const cookie = await staffCookie(ctx);
    const del = await ctx.app.request(`/api/customers/${contact.customerId}`, { method: 'DELETE', headers: { cookie } });
    assert.equal(del.status, 200);

    assert.equal(count(ctx.db, 'SELECT COUNT(*) AS n FROM wa_messages'), 0);
    assert.equal(count(ctx.db, 'SELECT COUNT(*) AS n FROM wa_contacts'), 0);
    assert.equal(count(ctx.db, 'SELECT COUNT(*) AS n FROM plant_photos'), 0);
    assert.equal(count(ctx.db, 'SELECT COUNT(*) AS n FROM plant_records'), 0);
    assert.equal(count(ctx.db, 'SELECT COUNT(*) AS n FROM customers'), 0);
    assert.equal(fs.existsSync(contactDir), false, 'arquivos de foto apagados do disco');
    // O custo da IA fica, sem vínculo com a pessoa.
    assert.ok(all<{ c: number | null }>(ctx.db, 'SELECT contact_id AS c FROM ai_runs').every((r) => r.c === null));
  });
});

describe('ClaudeAssistant (cliente do SDK falso, sem rede)', () => {
  test('o padrão é o Haiku 5.5, sem fallback (que ele não aceita); com ANTHROPIC_MODEL volta o fallback', async () => {
    const { ClaudeAssistant } = await import('../src/services/assistant.ts');
    const calls: any[] = [];
    const client = {
      beta: {
        messages: {
          create: async (params: any) => {
            calls.push(structuredClone(params));
            return {
              model: params.model,
              stop_reason: 'end_turn',
              content: [{ type: 'text', text: 'Oi!' }],
              usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
            };
          },
        },
      },
    };
    const turn = { context: 'c', history: [], message: { text: 'oi', images: [] } };
    await new ClaudeAssistant({ apiKey: 'x', client: client as any }).respond(turn as any, async () => ({ ok: true, content: '' }));
    assert.equal(calls[0].model, 'claude-haiku-5-5');
    assert.equal(calls[0].fallbacks, undefined);
    assert.equal(calls[0].betas, undefined);
    assert.deepEqual(calls[0].output_config, { effort: 'low' });

    const { loadConfig } = await import('../src/config.ts');
    assert.equal(loadConfig({ ANTHROPIC_MODEL: ' claude-sonnet-5-5 ' }).anthropicModel, 'claude-sonnet-5-5');
    await new ClaudeAssistant({ apiKey: 'x', model: 'claude-sonnet-5-5', client: client as any }).respond(turn as any, async () => ({ ok: true, content: '' }));
    assert.equal(calls[1].model, 'claude-sonnet-5-5');
    assert.equal(calls[1].fallbacks, 'default');
  });

  test('monta o pedido com Opus 5.5, effort low, fallbacks, cache no sistema, foto em base64 e loop de ferramentas', async () => {
    const { ClaudeAssistant, SYSTEM_PROMPT } = await import('../src/services/assistant.ts');
    const calls: any[] = [];
    const responses: any[] = [
      {
        model: 'claude-opus-5-5',
        stop_reason: 'tool_use',
        content: [{ type: 'tool_use', id: 'tu_1', name: 'ver_contexto', input: {} }],
        usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 0 },
      },
      {
        model: 'claude-opus-5-5',
        stop_reason: 'end_turn',
        content: [{ type: 'text', text: 'Sua planta está bem!' }],
        usage: { input_tokens: 12, output_tokens: 7, cache_read_input_tokens: 100, cache_creation_input_tokens: 0 },
      },
    ];
    const client = {
      beta: {
        messages: {
          create: async (params: any) => {
            calls.push(structuredClone(params));
            return responses.shift();
          },
        },
      },
    };
    const ai = new ClaudeAssistant({ apiKey: 'x', model: 'claude-opus-5-5', client: client as any });
    const toolCalls: string[] = [];
    const result = await ai.respond(
      {
        context: 'Contexto do sistema',
        history: [{ role: 'assistant', text: 'Oi!' }],
        message: { text: 'olha', images: [{ base64: 'AAAA', mediaType: 'image/jpeg' }] },
      },
      async (name) => {
        toolCalls.push(name);
        return { ok: true, content: '{"ok":true}' };
      },
    );

    assert.equal(result.text, 'Sua planta está bem!');
    assert.equal(result.usage.length, 2);
    assert.deepEqual(toolCalls, ['ver_contexto']);
    const first = calls[0];
    assert.equal(first.model, 'claude-opus-5-5');
    assert.deepEqual(first.output_config, { effort: 'low' });
    assert.equal(first.fallbacks, 'default');
    assert.deepEqual(first.betas, ['server-side-fallback-2026-07-01']);
    assert.equal(first.system[0].text, SYSTEM_PROMPT);
    assert.deepEqual(first.system[0].cache_control, { type: 'ephemeral' });
    assert.ok(first.tools.every((t: any) => t.strict === true));
    assert.equal(first.messages[0].content, 'Contexto do sistema');
    assert.equal(first.messages.at(-1).content[0].type, 'image');
    assert.equal(first.messages.at(-1).content[0].source.type, 'base64');
    // Segunda chamada: resultado da ferramenta volta numa mensagem de usuário.
    const last = calls[1].messages.at(-1);
    assert.equal(last.role, 'user');
    assert.equal(last.content[0].type, 'tool_result');
    assert.equal(last.content[0].tool_use_id, 'tu_1');
  });
});

describe('foto guiada: várias fotos, diagnóstico guardado e foto grande', () => {
  let ctx: Ctx;
  beforeEach(() => (ctx = setup()));

  test('duas fotos em sequência viram uma resposta com as duas imagens, ligadas à planta', async () => {
    const { db, assistant, whatsapp } = ctx;
    whatsapp.media.set('F1', { bytes: JPEG, mimeType: 'image/jpeg' });
    whatsapp.media.set('F2', { bytes: JPEG, mimeType: 'image/jpeg' });
    const { customerId, contactId } = linkedCustomer(db, PHONE);
    const plantId = addPlant(db, customerId, 'Costela');

    assistant.steps.push(async (turn, tools) => {
      assert.equal(turn.message.images.length, 2, 'a IA vê as duas fotos de uma vez');
      const r = await tools('registrar_diagnostico', {
        planta_id: plantId, estado: 'atencao', toxicidade: 'incerta', titulo: 'Folha amarela', orientacao: 'Regue menos.',
      });
      assert.ok(r.ok);
      return 'Avaliei as duas fotos.';
    });
    const before = whatsapp.sent.length;
    await send(ctx, msg.image('F1', 'inteira'), msg.image('F2', 'de perto'));

    assert.equal(assistant.turns.length, 1, 'uma chamada à IA só');
    assert.equal(whatsapp.sent.length - before, 1, 'uma resposta só');
    assert.equal(count(db, 'SELECT COUNT(*) AS n FROM plant_photos WHERE plant_id = ?', plantId), 2);
    const d = get<{ mediaPaths: string; plantId: number }>(db, 'SELECT media_paths AS mediaPaths, plant_id AS plantId FROM wa_diagnoses WHERE contact_id = ?', contactId)!;
    assert.equal(JSON.parse(d.mediaPaths).length, 2);
    assert.equal(d.plantId, plantId);
    assert.equal(count(db, 'SELECT COUNT(*) AS n FROM wa_messages WHERE contact_id = ? AND direction = ? AND processed_at IS NOT NULL', contactId, 'in'), 2);
  });

  test('diagnóstico grátis antigo (feito antes do cadastro) entra na ficha quando a planta é cadastrada', async () => {
    const { db } = ctx;
    await consented(ctx);
    const contact = contactOf(db)!;
    // Contato do fluxo anterior: o diagnóstico grátis foi gravado sem planta.
    const now0 = new Date().toISOString();
    run(db, 'UPDATE wa_contacts SET free_diagnosis_at = ? WHERE id = ?', now0, contact.id);
    const free = {
      id: Number(
        run(
          db,
          `INSERT INTO wa_diagnoses (contact_id, plant_id, health, toxicity, title, guidance, media_paths, created_at)
           VALUES (?, NULL, 'atencao', 'incerta', 'Excesso de rega', 'Espere a terra secar.', ?, ?)`,
          contact.id, JSON.stringify([`${contact.id}/antiga.jpg`]), now0,
        ).lastInsertRowid,
      ),
    };

    // Vira cliente (atalho) e cadastra a planta usando o diagnóstico grátis.
    const now = new Date().toISOString();
    const customerId = Number(
      run(db, `INSERT INTO customers (name, whatsapp, city, plan, cycle, notice_day, status, lgpd_consent, lgpd_consent_at, created_at, updated_at)
               VALUES ('Maria', '11987654321', 'SP', 'vaso', 'mensal', 'seg', 'ativo', 1, ?, ?, ?)`, now, now, now).lastInsertRowid,
    );
    run(db, `UPDATE wa_contacts SET customer_id = ?, stage = 'cliente' WHERE id = ?`, customerId, contact.id);
    const tools = createToolExecutor({ db, payment: ctx.services.payment, contactId: contact.id, inbound: null });
    const r = await tools('cadastrar_planta', {
      apelido: 'Costela', especie: null, luz: 'sombra', ambiente: 'dentro', vaso: 'barro', lugar: 'sala',
      usar_foto_atual: false, usar_diagnostico_gratis: true,
    });
    assert.ok(r.ok, r.content);
    const plantId = JSON.parse(r.content).planta_id as number;
    assert.equal(count(db, 'SELECT COUNT(*) AS n FROM plant_photos WHERE plant_id = ?', plantId), 1);
    assert.equal(count(db, `SELECT COUNT(*) AS n FROM plant_records WHERE plant_id = ? AND kind = 'diagnostico' AND photo_id IS NOT NULL`, plantId), 1);
    assert.equal(get<{ health: string }>(db, 'SELECT health FROM plants WHERE id = ?', plantId)!.health, 'atencao');
    assert.equal(get<{ plantId: number }>(db, 'SELECT plant_id AS plantId FROM wa_diagnoses WHERE id = ?', free.id)!.plantId, plantId);
  });

  test('o painel recebe os diagnósticos com as fotos avaliadas', async () => {
    const { db, assistant, whatsapp } = ctx;
    whatsapp.media.set('P1', { bytes: JPEG, mimeType: 'image/jpeg' });
    await consented(ctx);
    let plantaId = 0;
    assistant.steps.push(async (_t, tools) => {
      await tools('cadastrar_cliente', { nome: 'Maria', cidade: 'Campinas, SP', email: 'maria@exemplo.com' });
      const p = await tools('cadastrar_planta', {
        apelido: 'Costela', especie: null, luz: 'sombra', ambiente: 'dentro', vaso: 'barro', lugar: 'sala', usar_foto_atual: true, usar_diagnostico_gratis: false,
      });
      plantaId = JSON.parse(p.content).planta_id;
      const d = await tools('registrar_diagnostico', { planta_id: plantaId, estado: 'bem', toxicidade: 'incerta', titulo: 'Tudo certo', orientacao: 'Siga assim.' });
      assert.ok(d.ok, d.content);
      return 'Pronto.';
    });
    await send(ctx, msg.image('P1'));
    const cookie = await staffCookie(ctx);
    const res = await ctx.app.request(`/api/whatsapp/contacts/${contactOf(db)!.id}/messages`, { headers: { cookie } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.diagnoses.length, 1);
    assert.equal(body.diagnoses[0].title, 'Tudo certo');
    assert.equal(body.diagnoses[0].plantId, plantaId);
    assert.equal(body.diagnoses[0].photoUrls.length, 1);
    assert.match(body.diagnoses[0].photoUrls[0], /^\/api\/whatsapp\/messages\/\d+\/media$/);
  });

  test('foto grande demais: avisa o cliente, não chama a IA e não passa para a sócia', async () => {
    const { db, whatsapp } = ctx;
    whatsapp.media.set('BIG', { bytes: new Uint8Array(10 * 1024 * 1024 + 1), mimeType: 'image/jpeg' });
    await consented(ctx);
    const before = whatsapp.sent.length;
    await send(ctx, msg.image('BIG'));
    assert.equal(ctx.assistant.turns.length, 1, 'só a conversa do consentimento chamou a IA');
    assert.equal(whatsapp.sent.length - before, 1);
    assert.match((whatsapp.sent.at(-1) as { text: string }).text, /grande demais/);
    assert.equal(contactOf(db)!.needsHuman, 0);
  });
});

describe('cuidados e avisos da semana', () => {
  let ctx: Ctx;
  beforeEach(() => (ctx = setup()));
  // Domingo, 10 h em São Paulo (o aviso sai aos domingos para todos).
  const SUNDAY = new Date('2026-11-22T13:00:00Z');
  const MONDAY = new Date('2026-11-23T13:00:00Z');

  const deps = (noticeTemplate: string) =>
    ({ db: ctx.db, services: ctx.services as never, config: { ...loadConfig({}), noticeTemplate }, queue: ctx.queue });

  function seed(opts: { inboundAgoHours: number; day?: string }) {
    const { customerId, contactId } = linkedCustomer(ctx.db, PHONE);
    const plantId = addPlant(ctx.db, customerId, 'Costela');
    run(ctx.db, 'UPDATE customers SET notice_day = ? WHERE id = ?', opts.day ?? 'seg', customerId);
    run(ctx.db, 'UPDATE wa_contacts SET last_inbound_at = ? WHERE id = ?', new Date(SUNDAY.getTime() - opts.inboundAgoHours * 3600_000).toISOString(), contactId);
    run(ctx.db, `INSERT INTO reminders (plant_id, type, next_date, frequency_days, created_at) VALUES (?, 'rega', '2026-11-22', 7, ?)`, plantId, new Date().toISOString());
    return { customerId, contactId, plantId };
  }

  test('definir_cuidados cria e atualiza lembretes, valida os limites e alimenta a semana', async () => {
    const { customerId, contactId } = linkedCustomer(ctx.db, PHONE);
    const plantId = addPlant(ctx.db, customerId, 'Costela');
    const tools = createToolExecutor({ db: ctx.db, payment: ctx.services.payment, contactId, inbound: null });
    const none = { rega_proxima_em_dias: null, adubacao_proxima_em_dias: null };
    const ok = await tools('definir_cuidados', { planta_id: plantId, rega_a_cada_dias: 7, adubacao_a_cada_dias: 30, revisao_a_cada_dias: null, ...none });
    assert.ok(ok.ok, ok.content);
    assert.equal(count(ctx.db, 'SELECT COUNT(*) AS n FROM reminders WHERE plant_id = ?', plantId), 2);
    await tools('definir_cuidados', { planta_id: plantId, rega_a_cada_dias: 4, adubacao_a_cada_dias: null, revisao_a_cada_dias: null, ...none });
    assert.equal(count(ctx.db, `SELECT COUNT(*) AS n FROM reminders WHERE plant_id = ? AND type = 'rega' AND frequency_days = 4`, plantId), 1);
    assert.equal(count(ctx.db, 'SELECT COUNT(*) AS n FROM reminders WHERE plant_id = ?', plantId), 2, 'atualiza em vez de duplicar');
    const bad = await tools('definir_cuidados', { planta_id: plantId, rega_a_cada_dias: 0, adubacao_a_cada_dias: null, revisao_a_cada_dias: null, ...none });
    assert.equal(bad.ok, false);
    const week = JSON.parse((await tools('semana', {})).content);
    assert.equal(week.dias.length, 7);
    assert.ok(week.dias.some((d: { cuidados: { fazer: string }[] }) => d.cuidados.some((c) => c.fazer === 'regar se a terra estiver seca')));
    // A próxima rega pode ser marcada para hoje (terra seca na foto).
    await tools('definir_cuidados', { planta_id: plantId, rega_a_cada_dias: 4, adubacao_a_cada_dias: null, revisao_a_cada_dias: null, rega_proxima_em_dias: 0, adubacao_proxima_em_dias: null });
    const today = JSON.parse((await tools('semana', {})).content).dias[0];
    assert.ok(today.cuidados.some((c: { fazer: string }) => c.fazer === 'regar se a terra estiver seca'));
  });

  test('pausar_avisos grava a escolha do cliente', async () => {
    const { contactId } = linkedCustomer(ctx.db, PHONE);
    const tools = createToolExecutor({ db: ctx.db, payment: ctx.services.payment, contactId, inbound: null });
    await tools('pausar_avisos', { pausar: true });
    assert.equal(get<{ p: number }>(ctx.db, 'SELECT paused_notices AS p FROM wa_contacts WHERE id = ?', contactId)!.p, 1);
    await tools('pausar_avisos', { pausar: false });
    assert.equal(get<{ p: number }>(ctx.db, 'SELECT paused_notices AS p FROM wa_contacts WHERE id = ?', contactId)!.p, 0);
  });

  test('dentro da janela de 24 h o aviso vai como texto, uma vez por semana', async () => {
    seed({ inboundAgoHours: 2 });
    const r1 = await runWeeklyNotices(deps(''), SUNDAY);
    assert.equal(r1.sent, 1);
    const sent = ctx.whatsapp.sent.at(-1) as { kind: string; text: string };
    assert.equal(sent.kind, 'text');
    assert.match(sent.text, /Sua semana de 22\/11 a 28\/11/);
    assert.match(sent.text, /^\*Domingo, 22\/11\*\n💧 Regar se a terra estiver seca \(até a água sair pelo furo do vaso\)$/m);
    assert.match(sent.text, /^Nos outros dias, nada a fazer\.$/m);
    const r2 = await runWeeklyNotices(deps(''), new Date(SUNDAY.getTime() + 3600_000));
    assert.equal(r2.sent, 0, 'não repete no mesmo dia');
    assert.equal(r2.skipped, 1);
  });

  test('fora da janela usa o modelo aprovado; sem modelo, não envia', async () => {
    seed({ inboundAgoHours: 72 });
    assert.equal((await runWeeklyNotices(deps(''), SUNDAY)).sent, 0);
    assert.equal(ctx.whatsapp.sent.length, 0);
    const r = await runWeeklyNotices(deps('aviso_semanal'), SUNDAY);
    assert.equal(r.sent, 1);
    const t = ctx.whatsapp.sent.at(-1) as { kind: string; name: string; params: string[] };
    assert.equal(t.kind, 'template');
    assert.equal(t.name, 'semana_por_cuidado');
    assert.equal(t.params[0], 'Cliente');
    assert.ok(t.params.every((p) => !/\n/.test(p)), 'cada parâmetro em uma linha');
    const saved = get<{ body: string; payload: string }>(ctx.db, `SELECT body, payload FROM wa_messages WHERE type = 'template'`)!;
    assert.equal(saved.payload, 'semana_por_cuidado');
    assert.match(saved.body, /\n\n💧 \*Rega/, 'a conversa guarda o texto que o cliente viu');
  });

  test('modelo em blocos ainda não aprovado na Meta: cai no modelo antigo; outra falha não reenvia', async () => {
    seed({ inboundAgoHours: 72 });
    const original = ctx.whatsapp.sendTemplate.bind(ctx.whatsapp);
    const tried: string[] = [];
    let code = 131000;
    ctx.whatsapp.sendTemplate = async (to, name, ...rest) => {
      tried.push(name);
      if (name === 'semana_por_cuidado') throw new WhatsAppApiError(404, 'Graph API 404', code);
      return original(to, name, ...rest);
    };
    assert.equal((await runWeeklyNotices(deps('aviso_semanal'), SUNDAY)).failed, 1);
    assert.deepEqual(tried, ['semana_por_cuidado'], 'erro que não é do modelo: sem segunda mensagem');
    code = 132001;
    assert.equal((await runWeeklyNotices(deps('aviso_semanal'), SUNDAY)).sent, 1);
    const t = ctx.whatsapp.sent.at(-1) as { name: string; params: string[] };
    assert.equal(t.name, 'aviso_semanal');
    assert.deepEqual(t.params, ['Cliente', '💧 Regar se a terra estiver seca: Costela (domingo)']);
  });

  test('cadastro com o nono dígito usa a conversa que a Meta abriu sem ele', async () => {
    const { customerId, contactId } = seed({ inboundAgoHours: 2 });
    // A Meta informou o wa_id sem o 9; a conversa ainda não está ligada ao cadastro.
    run(ctx.db, `UPDATE wa_contacts SET phone = '551187654321', customer_id = NULL WHERE id = ?`, contactId);
    const r = await runWeeklyNotices(deps(''), SUNDAY);
    assert.equal(r.sent, 1, 'a janela de 24 h da conversa existente vale');
    assert.equal((ctx.whatsapp.sent.at(-1) as { to: string }).to, '551187654321');
    assert.equal(count(ctx.db, 'SELECT COUNT(*) AS n FROM wa_contacts'), 1, 'não cria um contato duplicado com o 9');
    assert.equal(get<{ c: number }>(ctx.db, 'SELECT customer_id AS c FROM wa_contacts WHERE id = ?', contactId)!.c, customerId);
  });

  test('não envia fora do domingo, antes das 9 h, com aviso pausado ou para quem não está ativo', async () => {
    const { customerId, contactId } = seed({ inboundAgoHours: 2, day: 'seg' });
    assert.equal((await runWeeklyNotices(deps(''), MONDAY)).sent, 0, 'segunda, mesmo com o dia antigo gravado como seg');
    assert.equal((await runWeeklyNotices(deps(''), new Date('2026-11-22T11:00:00Z'))).sent, 0, '8 h em São Paulo');
    run(ctx.db, 'UPDATE wa_contacts SET paused_notices = 1 WHERE id = ?', contactId);
    assert.equal((await runWeeklyNotices(deps(''), SUNDAY)).sent, 0, 'pausado');
    run(ctx.db, 'UPDATE wa_contacts SET paused_notices = 0 WHERE id = ?', contactId);
    run(ctx.db, `UPDATE customers SET status = 'cancelado' WHERE id = ?`, customerId);
    assert.equal((await runWeeklyNotices(deps(''), SUNDAY)).sent, 0, 'cancelado');
    assert.equal(ctx.whatsapp.sent.length, 0);
  });

  test('lembrete do teste grátis: ~20 h depois da oferta, dentro da janela, uma vez só', async () => {
    const { customerId, contactId } = linkedCustomer(ctx.db, PHONE);
    addPlant(ctx.db, customerId, 'Costela');
    run(ctx.db, `UPDATE customers SET status = 'aguardando_pagamento' WHERE id = ?`, customerId);
    const offerAt = new Date('2026-11-22T13:00:00Z');
    run(ctx.db, 'UPDATE wa_contacts SET offer_sent_at = ?, last_inbound_at = ? WHERE id = ?', offerAt.toISOString(), offerAt.toISOString(), contactId);
    const d = { db: ctx.db, services: ctx.services as never, config: loadConfig({}), queue: ctx.queue };

    assert.equal((await runFollowUps(d, new Date(offerAt.getTime() + 10 * 3600_000))).sent, 0, 'cedo demais');
    const r = await runFollowUps(d, new Date(offerAt.getTime() + 21 * 3600_000));
    assert.equal(r.sent, 1);
    const t = ctx.whatsapp.sent.at(-1) as { kind: string; text: string; buttons: { id: string }[] };
    assert.equal(t.kind, 'buttons');
    assert.match(t.text, /^Oi, Cliente! Como está a Costela hoje\?/);
    assert.deepEqual(t.buttons.map((b) => b.id), ['plano_vaso', 'plano_varanda', 'plano_jardim']);
    assert.equal((await runFollowUps(d, new Date(offerAt.getTime() + 22 * 3600_000))).sent, 0, 'uma vez só');
  });

  test('lembrete: janela fechada ou cliente que já pagou não recebe', async () => {
    const { customerId, contactId } = linkedCustomer(ctx.db, PHONE);
    run(ctx.db, `UPDATE customers SET status = 'aguardando_pagamento' WHERE id = ?`, customerId);
    const offerAt = new Date('2026-11-22T13:00:00Z');
    run(ctx.db, 'UPDATE wa_contacts SET offer_sent_at = ?, last_inbound_at = ? WHERE id = ?', offerAt.toISOString(), offerAt.toISOString(), contactId);
    const d = { db: ctx.db, services: ctx.services as never, config: loadConfig({}), queue: ctx.queue };
    assert.equal((await runFollowUps(d, new Date(offerAt.getTime() + 30 * 3600_000))).sent, 0, 'janela de 24 h fechada');
    run(ctx.db, 'UPDATE wa_contacts SET followup_sent_at = NULL, last_inbound_at = ? WHERE id = ?', new Date(offerAt.getTime() + 20 * 3600_000).toISOString(), contactId);
    run(ctx.db, `UPDATE customers SET status = 'ativo' WHERE id = ?`, customerId);
    assert.equal((await runFollowUps(d, new Date(offerAt.getTime() + 21 * 3600_000))).sent, 0, 'já assinou');
    assert.equal(ctx.whatsapp.sent.length, 0);
  });

  describe('lembrete do dia', () => {
    // Terça, 10 h em São Paulo.
    const TUESDAY = new Date('2026-11-24T13:00:00Z');
    const hot = new FixedWeather([{ date: '2026-11-24', tMax: 33, tMin: 22, rainMm: 0, rainProb: 0, code: 0 }]);
    const dayDeps = (dayAlertTemplate = '', weather?: FixedWeather) => ({
      db: ctx.db,
      services: { ...ctx.services, weather } as never,
      // Sem o modelo de rega, a rega fica no lembrete do dia (com ele, sai no lembrete próprio).
      config: { ...loadConfig({}), dayAlertTemplate, waterAlertTemplate: '' },
      queue: ctx.queue,
    });

    function seedDay(opts: { inboundAgoHours: number; light?: string; remindOn?: string }) {
      const { customerId, contactId } = linkedCustomer(ctx.db, PHONE);
      const plantId = addPlant(ctx.db, customerId, 'Lucinda');
      run(ctx.db, 'UPDATE plants SET light = ? WHERE id = ?', opts.light ?? 'sombra', plantId);
      run(ctx.db, 'UPDATE wa_contacts SET last_inbound_at = ? WHERE id = ?', new Date(TUESDAY.getTime() - opts.inboundAgoHours * 3600_000).toISOString(), contactId);
      if (opts.remindOn) {
        run(ctx.db, `INSERT INTO reminders (plant_id, type, next_date, frequency_days, created_at) VALUES (?, 'rega', ?, 7, ?)`, plantId, opts.remindOn, new Date().toISOString());
      }
      return { customerId, contactId, plantId };
    }

    test('às 10 h avisa o que fazer hoje, antes de a tarde começar, e só uma vez por dia', async () => {
      seedDay({ inboundAgoHours: 2, light: 'meia_sombra' });
      const early = new Date('2026-11-24T12:00:00Z'); // 9 h em São Paulo
      assert.equal((await runDayAlerts(dayDeps('', hot), early)).sent, 0, 'antes das 10 h');
      assert.equal(ctx.whatsapp.sent.length, 0);

      const r = await runDayAlerts(dayDeps('', hot), TUESDAY);
      assert.equal(r.sent, 1);
      const m = ctx.whatsapp.sent.at(-1) as { kind: string; text: string };
      assert.equal(m.kind, 'text');
      assert.match(m.text, /^Oi, Cliente! 🌿 Lembrete de hoje:/);
      assert.match(m.text, /\*Terça-feira, 24\/11\* .* 33°\n☀️ Tirar do sol forte \(afastar do vidro e do sol da tarde\)/);
      assert.match(m.text, /antes de a tarde começar/);
      assert.ok(!m.text.includes('Quarta'), 'só o dia de hoje');

      const again = await runDayAlerts(dayDeps('', hot), new Date(TUESDAY.getTime() + 3600_000));
      assert.equal(again.sent, 0, 'uma vez por dia');
      assert.equal(ctx.whatsapp.sent.length, 1);
    });

    test('cadastro do site sem conversa ligada: liga a conversa do número e lembra', async () => {
      const { customerId, contactId } = seedDay({ inboundAgoHours: 30, remindOn: '2026-11-24' });
      run(ctx.db, 'UPDATE wa_contacts SET customer_id = NULL WHERE id = ?', contactId);
      assert.equal((await runDayAlerts(dayDeps('lembrete_do_dia'), TUESDAY)).sent, 1);
      assert.equal(get<{ c: number }>(ctx.db, 'SELECT customer_id AS c FROM wa_contacts WHERE id = ?', contactId)!.c, customerId);
    });

    test('dia com nada a fazer não gera mensagem', async () => {
      seedDay({ inboundAgoHours: 2 });
      const r = await runDayAlerts(dayDeps(), TUESDAY);
      assert.equal(r.sent, 0);
      assert.equal(r.skipped, 1);
      assert.equal(ctx.whatsapp.sent.length, 0);
    });

    test('fora da janela de 24 h: sem modelo não envia; com modelo vai o resumo do dia', async () => {
      seedDay({ inboundAgoHours: 30, remindOn: '2026-11-24' });
      assert.equal((await runDayAlerts(dayDeps(), TUESDAY)).sent, 0, 'sem modelo');
      assert.equal(ctx.whatsapp.sent.length, 0);
      assert.equal((await runDayAlerts(dayDeps('lembrete_do_dia'), TUESDAY)).sent, 1);
      const t = ctx.whatsapp.sent.at(-1) as { kind: string; name: string; params: string[] };
      assert.equal(t.kind, 'template');
      assert.equal(t.name, 'cuidado_do_dia_1');
      assert.equal(t.params[0], 'Cliente');
      assert.match(t.params[1]!, /^💧 Regar se a terra estiver seca: Lucinda \(/);
    });

    test('pausado ou fora do horário não recebe; no domingo o aviso semanal já trouxe o dia', async () => {
      const { contactId } = seedDay({ inboundAgoHours: 2, remindOn: '2026-11-24' });
      run(ctx.db, 'UPDATE wa_contacts SET paused_notices = 1 WHERE id = ?', contactId);
      assert.equal((await runDayAlerts(dayDeps(), TUESDAY)).sent, 0, 'pausado');
      assert.equal((await runDayAlerts(dayDeps(), new Date('2026-11-24T21:30:00Z'))).sent, 0, 'depois das 18 h');
      run(ctx.db, 'UPDATE wa_contacts SET paused_notices = 0 WHERE id = ?', contactId);
      run(ctx.db, 'UPDATE customers SET last_notice_at = ?', TUESDAY.toISOString());
      assert.equal((await runDayAlerts(dayDeps(), TUESDAY)).sent, 0, 'o aviso semanal de hoje já trouxe o dia');
      assert.equal(ctx.whatsapp.sent.length, 0);
    });
  });

  describe('lembrete de rega', () => {
    // Terça, 10 h em São Paulo.
    const TUESDAY = new Date('2026-11-24T13:00:00Z');
    const waterDeps = (waterAlertTemplate = '') => ({
      db: ctx.db,
      services: { ...ctx.services, weather: undefined } as never,
      config: { ...loadConfig({}), waterAlertTemplate },
      queue: ctx.queue,
    });

    function seedWater(opts: { inboundAgoHours: number; remindOn?: string; phone?: string }) {
      const { customerId, contactId } = linkedCustomer(ctx.db, opts.phone ?? PHONE);
      const plantId = addPlant(ctx.db, customerId, 'Lucinda');
      run(ctx.db, 'UPDATE wa_contacts SET last_inbound_at = ? WHERE id = ?', new Date(TUESDAY.getTime() - opts.inboundAgoHours * 3600_000).toISOString(), contactId);
      const reminderId = Number(
        run(
          ctx.db,
          `INSERT INTO reminders (plant_id, type, next_date, frequency_days, created_at) VALUES (?, 'rega', ?, 7, ?)`,
          plantId, opts.remindOn ?? '2026-11-20', new Date().toISOString(),
        ).lastInsertRowid,
      );
      return { customerId, contactId, plantId, reminderId };
    }
    const waterRow = (id: number) =>
      get<{ alertOn: string | null; snooze: string | null; doneAt: string | null; nextDate: string }>(
        ctx.db,
        'SELECT water_alert_on AS alertOn, water_snooze_until AS snooze, done_at AS doneAt, next_date AS nextDate FROM reminders WHERE id = ?',
        id,
      )!;

    test('às 10 h manda "NOME, sua planta X precisa ser regada hoje." com os dois botões, uma vez por dia', async () => {
      const { reminderId } = seedWater({ inboundAgoHours: 2 });
      assert.equal((await runWaterReminders(waterDeps(), new Date('2026-11-24T12:00:00Z'))).sent, 0, 'antes das 10 h');

      const r = await runWaterReminders(waterDeps(), TUESDAY);
      assert.equal(r.sent, 1);
      const m = ctx.whatsapp.sent.at(-1) as { kind: string; text: string; buttons: { id: string; title: string }[] };
      assert.equal(m.kind, 'buttons');
      assert.match(m.text, /^Cliente, sua planta \*Lucinda\* precisa ser regada hoje\. 💧\n\nAntes, toque a terra/);
      assert.deepEqual(m.buttons, [
        { id: `rega_feita_${reminderId}`, title: 'Já reguei' },
        { id: `rega_depois_${reminderId}`, title: 'Me lembra mais tarde' },
      ]);
      assert.equal(waterRow(reminderId).alertOn, '2026-11-24');

      assert.equal((await runWaterReminders(waterDeps(), new Date(TUESDAY.getTime() + 3600_000))).sent, 0, 'uma vez por dia');
      assert.equal(ctx.whatsapp.sent.length, 1);
    });

    test('"Já reguei" anota a rega, agenda a próxima e não chama a IA', async () => {
      const { reminderId, plantId } = seedWater({ inboundAgoHours: 2 });
      await runWaterReminders(waterDeps(), TUESDAY);
      const before = ctx.whatsapp.sent.length;
      await send(ctx, msg.button(`rega_feita_${reminderId}`, 'Já reguei'));

      const today = todayISO();
      const row = waterRow(reminderId);
      assert.equal(row.doneAt, today);
      assert.equal(row.nextDate, addDays(today, 7));
      assert.equal(count(ctx.db, `SELECT COUNT(*) AS n FROM plant_records WHERE plant_id = ? AND kind = 'feito' AND title = 'Rega feita'`, plantId), 1);
      const out = ctx.whatsapp.sent.slice(before) as { kind: string; text: string }[];
      assert.equal(out.length, 1);
      assert.match(out[0]!.text, /^Anotado! Lucinda regada hoje\./);
      assert.equal(ctx.assistant.turns.length, 0, 'a IA não foi chamada');

      // Tocar de novo (mensagem antiga) não anota outra rega.
      await send(ctx, msg.button(`rega_feita_${reminderId}`, 'Já reguei'));
      assert.match((ctx.whatsapp.sent.at(-1) as { text: string }).text, /já está anotada/);
      assert.equal(count(ctx.db, `SELECT COUNT(*) AS n FROM plant_records WHERE plant_id = ? AND kind = 'feito'`, plantId), 1);
      assert.equal((await runWaterReminders(waterDeps(), new Date(TUESDAY.getTime() + 3600_000))).sent, 0, 'rega feita: sem novo lembrete');
    });

    test('"Me lembra mais tarde" repete o lembrete 2 horas depois, e de novo se pedir outra vez', async () => {
      const { reminderId, contactId } = seedWater({ inboundAgoHours: 2 });
      await runWaterReminders(waterDeps(), TUESDAY);
      await send(ctx, msg.button(`rega_depois_${reminderId}`, 'Me lembra mais tarde'));
      assert.match((ctx.whatsapp.sent.at(-1) as { text: string }).text, /daqui a umas 2 horas/);
      const snooze = Date.parse(waterRow(reminderId).snooze!);
      assert.ok(Math.abs(snooze - (Date.now() + 2 * 3600_000)) < 60_000, 'agendado para daqui a 2 horas');
      assert.equal(waterRow(reminderId).doneAt, null, 'não anota a rega');
      assert.equal(ctx.assistant.turns.length, 0, 'a IA não foi chamada');

      // O relógio do teste é fixo: agenda para as 12 h em São Paulo e fixa a janela da conversa.
      run(ctx.db, 'UPDATE reminders SET water_snooze_until = ? WHERE id = ?', '2026-11-24T15:00:00.000Z', reminderId);
      run(ctx.db, 'UPDATE wa_contacts SET last_inbound_at = ? WHERE id = ?', '2026-11-24T13:05:00.000Z', contactId);
      const sentBefore = ctx.whatsapp.sent.length;
      assert.equal((await runWaterReminders(waterDeps(), new Date('2026-11-24T14:00:00Z'))).sent, 0, 'ainda não deu 2 horas');
      const again = await runWaterReminders(waterDeps(), new Date('2026-11-24T15:00:00Z'));
      assert.equal(again.sent, 1);
      const m = ctx.whatsapp.sent.at(-1) as { kind: string; text: string; buttons: { id: string }[] };
      assert.equal(m.kind, 'buttons');
      assert.match(m.text, /^Cliente, sua planta \*Lucinda\* precisa ser regada hoje\. 💧\n\nAntes, toque a terra/);
      assert.equal(m.buttons[0]!.id, `rega_feita_${reminderId}`);
      assert.equal(waterRow(reminderId).snooze, null);
      assert.equal(ctx.whatsapp.sent.length, sentBefore + 1);
      assert.equal((await runWaterReminders(waterDeps(), new Date('2026-11-24T16:00:00Z'))).sent, 0, 'sem novo pedido, não repete');
    });

    test('fora da janela de 24 h: sem modelo não envia; com modelo vão nome, planta e os dois botões', async () => {
      const { reminderId } = seedWater({ inboundAgoHours: 30 });
      assert.equal((await runWaterReminders(waterDeps(), TUESDAY)).sent, 0, 'sem modelo');
      assert.equal(ctx.whatsapp.sent.length, 0);
      assert.equal((await runWaterReminders(waterDeps('lembrete_de_rega'), TUESDAY)).sent, 1);
      const t = ctx.whatsapp.sent.at(-1) as { kind: string; name: string; params: string[]; quickReplies: string[] };
      assert.equal(t.kind, 'template');
      assert.equal(t.name, 'lembrete_de_rega');
      assert.deepEqual(t.params, ['Cliente', 'Lucinda']);
      assert.deepEqual(t.quickReplies, [`rega_feita_${reminderId}`, `rega_depois_${reminderId}`]);

      // O toque no botão do modelo chega como "button" e é tratado igual.
      await webhook(ctx, envelope([{ from: PHONE, id: 'wamid.QR1', timestamp: '1', type: 'button', button: { text: 'Já reguei', payload: `rega_feita_${reminderId}` } }]));
      assert.equal(waterRow(reminderId).doneAt, todayISO());
    });

    test('só pede rega no dia certo: rotina futura, pausado e depois das 18 h (primeiro lembrete) não recebem', async () => {
      const { contactId, reminderId } = seedWater({ inboundAgoHours: 2, remindOn: '2026-11-27' });
      assert.equal((await runWaterReminders(waterDeps(), TUESDAY)).sent, 0, 'rega só na sexta');
      run(ctx.db, `UPDATE reminders SET next_date = '2026-11-20' WHERE id = ?`, reminderId);
      run(ctx.db, 'UPDATE wa_contacts SET paused_notices = 1 WHERE id = ?', contactId);
      assert.equal((await runWaterReminders(waterDeps(), TUESDAY)).sent, 0, 'pausado');
      run(ctx.db, 'UPDATE wa_contacts SET paused_notices = 0 WHERE id = ?', contactId);
      const evening = new Date('2026-11-24T22:00:00Z'); // 19 h em São Paulo
      assert.equal((await runWaterReminders(waterDeps(), evening)).sent, 0, 'o primeiro lembrete não sai à noite');
      assert.equal(ctx.whatsapp.sent.length, 0);
    });

    test('o id do botão de outra pessoa não vale', async () => {
      const mine = seedWater({ inboundAgoHours: 2 });
      const other = seedWater({ inboundAgoHours: 2, phone: '5511922222222' });
      ctx.assistant.steps.push(async () => 'Não achei esse lembrete. Quer que eu veja suas plantas?');
      await send(ctx, msg.button(`rega_feita_${other.reminderId}`, 'Já reguei'));
      assert.equal(waterRow(other.reminderId).doneAt, null);
      assert.equal(waterRow(mine.reminderId).doneAt, null);
      assert.equal(count(ctx.db, `SELECT COUNT(*) AS n FROM plant_records WHERE kind = 'feito'`), 0);
    });

    test('com o lembrete de rega ativo, o lembrete do dia deixa a rega de fora', async () => {
      seedWater({ inboundAgoHours: 2, remindOn: '2026-11-24' });
      const r = await runDayAlerts({ ...waterDeps(), config: loadConfig({}) }, TUESDAY);
      assert.equal(r.sent, 0);
      assert.equal(r.skipped, 1);
      assert.equal(ctx.whatsapp.sent.length, 0);
    });
  });

  test('a rota interna do cron exige a chave e dispara o aviso', async () => {
    seed({ inboundAgoHours: 2 });
    const config = { ...loadConfig({ INTERNAL_API_KEY: 'chave-do-cron' }), dbPath: ':memory:', mediaDir: ctx.mediaDir };
    const app = createApp({ db: ctx.db, config, services: ctx.services as never, queue: ctx.queue });
    const denied = await app.request('/api/internal/notices/run', { method: 'POST' });
    assert.equal(denied.status, 401);
    const res = await app.request('/api/internal/notices/run', { method: 'POST', headers: { 'x-internal-key': 'chave-do-cron' } });
    assert.equal(res.status, 200);
    assert.equal(typeof (await res.json()).sent, 'number');
  });
});

describe('nomes dos modelos de aviso', () => {
  test('sem a variável, vale o nome padrão; off desliga; nome preenchido vale', () => {
    const empty = loadConfig({});
    assert.equal(empty.noticeTemplate, 'aviso_semanal');
    assert.equal(empty.dayAlertTemplate, 'lembrete_do_dia');
    assert.equal(empty.waterAlertTemplate, 'lembrete_de_rega');
    const set = loadConfig({ WHATSAPP_NOTICE_TEMPLATE: ' outro_aviso ', WHATSAPP_DAY_ALERT_TEMPLATE: 'off', WHATSAPP_WATER_TEMPLATE: '' });
    assert.equal(set.noticeTemplate, 'outro_aviso');
    assert.equal(set.dayAlertTemplate, '');
    assert.equal(set.waterAlertTemplate, 'lembrete_de_rega');
  });
});
