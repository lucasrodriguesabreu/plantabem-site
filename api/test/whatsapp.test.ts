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
import { TOOL_DEFINITIONS, createToolExecutor, type ToolExecutor } from '../src/services/assistantTools.ts';
import { DisabledGoogleAuth } from '../src/services/google.ts';
import { NoopWhatsAppService } from '../src/services/whatsapp.ts';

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

  test('o fluxo grava contato, consentimento, diagnóstico grátis, cliente e planta com foto', async () => {
    const { assistant, whatsapp, db } = ctx;
    ctx.whatsapp.media.set('MEDIA1', { bytes: JPEG, mimeType: 'image/jpeg' });
    ctx.whatsapp.media.set('MEDIA2', { bytes: JPEG, mimeType: 'image/jpeg' });

    // 1. Primeiro contato: pedido de consentimento com botões e link da privacidade.
    await send(ctx, msg.text('Oi, minha planta está morrendo'));
    const contact0 = contactOf(db)!;
    assert.equal(contact0.stage, 'novo');
    assert.equal(contact0.consentAt, null);
    const prompt = whatsapp.sent.at(-1)!;
    assert.equal(prompt.kind, 'buttons');
    assert.ok(prompt.kind === 'buttons' && prompt.text.includes('https://plantabem.exemplo/privacidade'));
    assert.match(prompt.kind === 'buttons' ? prompt.text : '', /inteligência artificial/);

    // 2. Toca em "Aceito": consentimento gravado e a IA continua.
    assistant.steps.push(async (turn) => {
      assert.match(turn.context, /"consentimento_lgpd": true/);
      return 'Obrigada! Eu sou uma IA. Me manda uma foto da planta.';
    });
    await send(ctx, msg.button('lgpd_aceito', 'Aceito'));
    assert.ok(contactOf(db)!.consentAt);

    // 3. Foto: diagnóstico grátis.
    assistant.steps.push(async (turn, tools) => {
      assert.ok(turn.message.image, 'a foto chega em base64');
      assert.equal(turn.message.image!.mediaType, 'image/jpeg');
      assert.equal(Buffer.from(turn.message.image!.base64, 'base64').length, JPEG.length);
      const r = await tools('registrar_diagnostico', {
        planta_id: null,
        estado: 'atencao',
        toxicidade: 'incerta',
        titulo: 'Excesso de rega',
        orientacao: 'Espere a terra secar.',
      });
      assert.ok(r.ok, r.content);
      return 'Parece excesso de rega. Quer assinar?';
    });
    await send(ctx, msg.image('MEDIA1', 'é essa'));
    const afterDiag = contactOf(db)!;
    assert.ok(afterDiag.freeDiagnosisAt);
    assert.equal(afterDiag.stage, 'teste');

    // 4. Cadastro e link de pagamento.
    assistant.steps.push(async (_turn, tools) => {
      const r = await tools('cadastrar_cliente', {
        nome: 'Maria Souza',
        cidade: 'Campinas, SP',
        plano: 'vaso',
        ciclo: 'mensal',
        dia_aviso: 'seg',
        email: null,
      });
      assert.ok(r.ok, r.content);
      const link = await tools('link_pagamento', {});
      assert.equal(JSON.parse(link.content).link, 'https://pagamento.exemplo/teste');
      return 'Pronto! Pague aqui: https://pagamento.exemplo/teste';
    });
    await send(ctx, msg.text('Sou Maria, de Campinas. Quero o Vaso mensal, aviso na segunda.'));
    const customer = get<{ id: number; source: string; status: string; whatsapp: string; plan: string; consent: string }>(
      db,
      'SELECT id, source, status, whatsapp, plan, lgpd_consent_at AS consent FROM customers',
    )!;
    assert.equal(customer.source, 'whatsapp');
    assert.equal(customer.status, 'aguardando_pagamento');
    assert.equal(customer.whatsapp, '11987654321');
    assert.equal(customer.plan, 'vaso');
    assert.equal(customer.consent, contactOf(db)!.consentAt);
    assert.equal(contactOf(db)!.customerId, customer.id);
    assert.equal(contactOf(db)!.stage, 'cadastro');

    // 5. Planta cadastrada a partir da foto.
    assistant.steps.push(async (_turn, tools) => {
      const r = await tools('cadastrar_planta', {
        apelido: 'Costela da sala',
        especie: 'Costela-de-adão (Monstera deliciosa)',
        luz: 'meia_sombra',
        ambiente: 'dentro',
        vaso: 'plástico com furo',
        lugar: 'sala, perto da janela',
        usar_foto_atual: true,
      });
      assert.ok(r.ok, r.content);
      return 'Cadastrei a Costela da sala!';
    });
    await send(ctx, msg.image('MEDIA2', 'cadastra essa, fica na sala'));

    const plant = get<{ id: number; location: string; species: string }>(db, 'SELECT id, location, species FROM plants')!;
    assert.equal(plant.location, 'sala, perto da janela');
    const photo = get<{ mediaPath: string }>(db, 'SELECT media_path AS mediaPath FROM plant_photos WHERE plant_id = ?', plant.id)!;
    assert.ok(fs.existsSync(path.join(ctx.mediaDir, photo.mediaPath)), 'foto salva em disco');
    assert.equal(count(db, `SELECT COUNT(*) AS n FROM plant_records WHERE plant_id = ? AND kind = 'cadastro'`, plant.id), 1);

    // Respostas da IA gravadas e enviadas; custo registrado por chamada.
    assert.equal(count(db, `SELECT COUNT(*) AS n FROM wa_messages WHERE direction = 'out' AND author = 'ia'`), 5);
    assert.equal(count(db, 'SELECT COUNT(*) AS n FROM ai_runs'), 4);
    assert.equal(count(db, `SELECT COUNT(*) AS n FROM wa_messages WHERE direction = 'in' AND processed_at IS NULL`), 0);
    assert.equal(whatsapp.read.length, 5, 'mensagens marcadas como lidas');
    assert.equal(assistant.steps.length, 0);

    // Histórico: a IA vê as mensagens anteriores.
    const lastTurn = assistant.turns.at(-1)!;
    assert.ok(lastTurn.history.some((h) => h.role === 'assistant' && h.text.includes('Pague aqui')));
  });

  test('o diagnóstico grátis é um só para quem não assina', async () => {
    await consented(ctx);
    const args = { planta_id: null, estado: 'bem', toxicidade: 'incerta', titulo: 'Tudo bem', orientacao: 'Siga assim.' };
    ctx.assistant.steps.push(async (_t, tools) => ((await tools('registrar_diagnostico', args)).ok ? 'ok' : 'erro'));
    ctx.assistant.steps.push(async (_t, tools) => ((await tools('registrar_diagnostico', args)).ok ? 'ok' : 'erro'));
    await send(ctx, msg.text('olha essa'));
    await send(ctx, msg.text('e essa outra?'));
    const results = ctx.assistant.toolResults.filter((r) => r.name === 'registrar_diagnostico');
    assert.deepEqual(results.map((r) => r.ok), [true, false]);
    assert.match(results[1]!.content.erro, /grátis/);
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
      { apelido: 'X', especie: null, luz: 'sombra', ambiente: 'dentro', vaso: 'barro', lugar: null, usar_foto_atual: false },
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
      await tools('cadastrar_cliente', { nome: 'Maria', cidade: 'Campinas', plano: 'vaso', ciclo: 'mensal', dia_aviso: 'qua', email: null });
      await tools('cadastrar_planta', {
        apelido: 'Lírio',
        especie: null,
        luz: 'sombra',
        ambiente: 'dentro',
        vaso: 'cerâmica',
        lugar: 'quarto',
        usar_foto_atual: true,
      });
      await tools('registrar_diagnostico', { planta_id: null, estado: 'analise', toxicidade: 'segura', titulo: 'Em análise', orientacao: 'Mande outra foto.' });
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
    const ai = new ClaudeAssistant({ apiKey: 'x', client: client as any });
    const toolCalls: string[] = [];
    const result = await ai.respond(
      {
        context: 'Contexto do sistema',
        history: [{ role: 'assistant', text: 'Oi!' }],
        message: { text: 'olha', image: { base64: 'AAAA', mediaType: 'image/jpeg' } },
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
