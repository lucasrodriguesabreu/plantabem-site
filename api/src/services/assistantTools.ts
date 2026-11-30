import { z } from 'zod';
import { all, get, run, transaction, type DB } from '../db.ts';
import { addDays, nowISO, todayISO } from '../lib/dates.ts';
import { loadWeekPlan } from '../lib/weekPlan.ts';
import { PLAN_TABLE, CYCLES, PLANS, planPrice, smallestPlanFor, type PlanId } from '../plans.ts';
import { ENVIRONMENT, LIGHT, TOXICITY, WEEKDAYS } from '../types.ts';
import type { PaymentService } from './payment.ts';
import type { WeatherService } from './weather.ts';

/**
 * Ferramentas que a IA usa para ler e gravar no banco.
 *
 * Segurança: o contato (e, a partir dele, o cliente) vem SEMPRE do servidor,
 * em `ToolContext`. Nenhuma ferramenta aceita `contact_id` ou `customer_id`
 * do modelo, e toda planta pedida é conferida contra o cliente do contato.
 */

export interface ToolContext {
  db: DB;
  payment: PaymentService;
  /** Previsão do tempo para a ferramenta `semana` (ausente = sem clima). */
  weather?: WeatherService;
  contactId: number;
  /** Mensagem que está sendo respondida (para vincular a foto dela). */
  inbound: {
    waMessageId: string | null;
    /** Foto da mensagem atual. */
    mediaPath: string | null;
    /** Todas as fotos desta rodada (as recentes ainda sem diagnóstico + a atual, que vem por último). */
    mediaPaths: string[];
  } | null;
}

export interface ToolOutcome {
  ok: boolean;
  /** JSON devolvido ao modelo como `tool_result`. */
  content: string;
}

export type ToolExecutor = (name: string, input: unknown) => Promise<ToolOutcome>;

class ToolError extends Error {}

export const HEALTH = ['bem', 'atencao', 'analise'] as const;
const CARE = ['rega', 'adubacao', 'revisao', 'poda', 'replantio', 'outro'] as const;
const REMINDER_CARE = new Set(['rega', 'adubacao', 'revisao']);

// Esquemas de entrada. Sem limites de tamanho/números no esquema (o modo
// `strict` não aceita todos); os limites são aplicados em `clip` abaixo.
const S = {
  ver_contexto: z.strictObject({}),
  registrar_consentimento: z.strictObject({}),
  cadastrar_cliente: z.strictObject({
    nome: z.string().describe('Nome do cliente, como ele confirmou.'),
    cidade: z.string().describe('Cidade e estado, ex.: "Campinas, SP".'),
    email: z
      .string()
      .nullable()
      .describe('E-mail, só se o cliente já informou; null no teste grátis (ele é pedido depois do pagamento, com informar_email).'),
  }),
  informar_email: z.strictObject({
    email: z.string().describe('E-mail que o cliente informou.'),
  }),
  escolher_plano: z.strictObject({
    plano: z.enum(PLANS).describe('vaso (até 5 plantas), varanda (até 15) ou jardim (até 40).'),
    ciclo: z.enum(CYCLES),
  }),
  cadastrar_planta: z.strictObject({
    apelido: z.string().describe('Como o cliente chama a planta, ex.: "a costela da sala".'),
    especie: z.string().nullable().describe('Nome popular e científico, só se a identificação for segura; senão null.'),
    luz: z.enum(LIGHT),
    ambiente: z.enum(ENVIRONMENT),
    vaso: z.string().describe('Tipo de vaso, ex.: "plástico com furo", "cerâmica".'),
    lugar: z.string().nullable().describe('Onde fica, nas palavras do cliente: "sala, perto da janela".'),
    usar_foto_atual: z.boolean().describe('true para guardar na ficha as fotos desta conversa (a da mensagem atual e as enviadas junto).'),
    usar_diagnostico_gratis: z
      .boolean()
      .describe('true quando esta planta é a do diagnóstico grátis já feito: copia o diagnóstico e as fotos dele para a ficha.'),
  }),
  ficha_planta: z.strictObject({ planta_id: z.number().int() }),
  renomear_planta: z.strictObject({
    planta_id: z.number().int(),
    apelido: z.string().describe('O novo nome, exatamente como o cliente pediu (até 60 caracteres), ex.: "Rosinha".'),
  }),
  registrar_diagnostico: z.strictObject({
    planta_id: z
      .number()
      .int()
      .nullable()
      .describe('Planta cadastrada; null no diagnóstico grátis de quem ainda não tem cadastro.'),
    estado: z.enum(HEALTH).describe('bem, atencao, ou analise quando não houver certeza.'),
    toxicidade: z.enum(TOXICITY).describe('Use "segura" só com certeza; na dúvida, "incerta".'),
    titulo: z.string().describe('Resumo curto, ex.: "Excesso de rega".'),
    orientacao: z.string().describe('O que o cliente deve fazer, passo a passo.'),
  }),
  definir_cuidados: z.strictObject({
    planta_id: z.number().int(),
    rega_a_cada_dias: z.number().int().nullable().describe('De quantos em quantos dias regar (1 a 90); null = não mexer.'),
    adubacao_a_cada_dias: z.number().int().nullable().describe('De quantos em quantos dias adubar (7 a 365); null = não mexer.'),
    revisao_a_cada_dias: z.number().int().nullable().describe('De quantos em quantos dias revisar folhas e pragas (7 a 90); null = não mexer.'),
    rega_proxima_em_dias: z
      .number()
      .int()
      .nullable()
      .describe('Em quantos dias deve ser a próxima rega (0 = hoje), pela foto e pelo que o cliente contou: terra seca ou última rega há tempo → 0. null = um ciclo inteiro a partir de hoje.'),
    adubacao_proxima_em_dias: z
      .number()
      .int()
      .nullable()
      .describe('Em quantos dias deve ser a próxima adubação (0 = hoje). Planta estressada ou recém-replantada: espere. null = um ciclo inteiro a partir de hoje.'),
  }),
  pausar_avisos: z.strictObject({
    pausar: z.boolean().describe('true para parar o aviso semanal; false para voltar a enviar.'),
  }),
  marcar_feito: z.strictObject({
    planta_id: z.number().int(),
    cuidado: z.enum(CARE),
    observacao: z.string().nullable(),
  }),
  semana: z.strictObject({}),
  link_pagamento: z.strictObject({}),
  encaminhar_socia: z.strictObject({
    motivo: z.string().describe('Por que uma pessoa precisa assumir (ex.: "ingestão por gato", "pedido de cancelamento").'),
  }),
};

export type ToolName = keyof typeof S;

const DESCRIPTIONS: Record<ToolName, string> = {
  ver_contexto:
    'Lê a situação atual do contato: etapa, consentimento, se já usou o diagnóstico grátis, cadastro, plano, limite de plantas e a lista de plantas com id.',
  registrar_consentimento:
    'Grava o aceite à política de privacidade. Só funciona se a última mensagem do cliente foi o toque no botão "Aceito".',
  cadastrar_cliente:
    'Etapa "cadastro": cria o cadastro do cliente (teste grátis, aguardando pagamento) com nome, cidade e e-mail, os três informados por ele. O telefone é o deste WhatsApp.',
  informar_email: 'Grava ou corrige o e-mail do cliente (pedido depois do pagamento, uma vez só).',
  escolher_plano:
    'Etapa "plano": grava o plano e o ciclo que o cliente escolheu (só antes de pagar). Depois chame link_pagamento.',
  cadastrar_planta:
    'Etapa "planta": cadastra a planta na ficha, depois de ter apelido, lugar, luz, ambiente, vaso e a foto. No teste grátis cabe 1 planta; assinantes respeitam o limite do plano.',
  ficha_planta: 'Lê a ficha de uma planta do cliente: dados, fotos, histórico de registros e próximos cuidados.',
  renomear_planta:
    'Troca o nome (apelido) de uma planta já cadastrada, quando o cliente pedir para chamar de outro nome. Use o nome que ele escolheu, sem mudar.',
  registrar_diagnostico:
    'Grava um diagnóstico no histórico da planta (planta_id). No teste grátis, é o diagnóstico da planta cadastrada, com a foto desta mensagem, e só vale uma vez.',
  definir_cuidados:
    'Define ou atualiza a rotina de cuidados de uma planta (rega, adubação, revisão) em dias. É o que alimenta o aviso semanal: chame depois de cadastrar a planta e quando um diagnóstico mudar a rotina.',
  pausar_avisos: 'Pausa ou retoma o aviso semanal deste cliente, a pedido dele.',
  marcar_feito: 'Registra na ficha um cuidado que o cliente disse que fez (regou, adubou, podou...).',
  semana: 'A semana dia a dia (hoje e os próximos 6 dias): o tempo previsto na cidade do cliente e o que fazer com cada planta, com o porquê. Inclui os atrasados (no dia de hoje).',
  link_pagamento: 'Devolve o link de pagamento da assinatura do cliente já cadastrado.',
  encaminhar_socia:
    'Passa a conversa para uma das sócias e silencia a IA neste contato até a equipe devolver. Use em ingestão por pet ou criança, pedido de cancelamento, reclamação ou quando não souber ajudar.',
};

/** Remove do JSON Schema o que o modo `strict` não aceita. */
export function strictSchema(schema: z.ZodType): Record<string, unknown> {
  const drop = new Set(['$schema', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'minLength', 'maxLength', 'pattern', 'format']);
  const clean = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(clean);
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).filter(([k]) => !drop.has(k)).map(([k, x]) => [k, clean(x)]));
    }
    return v;
  };
  const out = clean(z.toJSONSchema(schema)) as Record<string, unknown>;
  out.required ??= [];
  return out;
}

/** Definições na ordem fixa (a ordem faz parte do prefixo do cache). */
export const TOOL_DEFINITIONS = (Object.keys(S) as ToolName[]).map((name) => ({
  name,
  description: DESCRIPTIONS[name],
  input_schema: strictSchema(S[name]) as { type: 'object'; [k: string]: unknown },
  strict: true as const,
}));

const clip = (s: string | null, max: number) => (s === null ? null : s.trim().slice(0, max) || null);
const need = (s: string | null, label: string) => {
  if (!s) throw new ToolError(`${label} está vazio.`);
  return s;
};

type ContactRow = {
  id: number;
  phone: string;
  profileName: string | null;
  customerId: number | null;
  stage: 'novo' | 'teste' | 'cadastro' | 'cliente';
  freeDiagnosisAt: string | null;
  consentAt: string | null;
  needsHuman: number;
};
type CustomerRow = {
  id: number;
  name: string;
  city: string;
  status: 'aguardando_pagamento' | 'ativo' | 'cancelado';
  plan: PlanId;
  cycle: (typeof CYCLES)[number];
  noticeDay: string;
  email: string | null;
  whatsapp: string;
};

export function loadContact(db: DB, id: number): ContactRow {
  const row = get<ContactRow>(
    db,
    `SELECT id, phone, profile_name AS profileName, customer_id AS customerId, stage,
            free_diagnosis_at AS freeDiagnosisAt, consent_at AS consentAt, needs_human AS needsHuman
       FROM wa_contacts WHERE id = ?`,
    id,
  );
  if (!row) throw new ToolError('Contato não encontrado.');
  return { ...row };
}

function loadCustomer(db: DB, contact: ContactRow): CustomerRow | null {
  if (!contact.customerId) return null;
  const row = get<CustomerRow>(
    db,
    `SELECT id, name, city, status, plan, cycle, notice_day AS noticeDay, email, whatsapp FROM customers WHERE id = ?`,
    contact.customerId,
  );
  return row ? { ...row } : null;
}

function requireCustomer(db: DB, contact: ContactRow): CustomerRow {
  const customer = loadCustomer(db, contact);
  if (!customer || customer.status === 'cancelado') {
    throw new ToolError('Este contato ainda não tem assinatura. Primeiro faça o cadastro (cadastrar_cliente).');
  }
  return customer;
}

function ownedPlant(db: DB, customerId: number, plantId: number) {
  const row = get<{ id: number; nickname: string; toxicity: string }>(
    db,
    'SELECT id, nickname, toxicity FROM plants WHERE id = ? AND customer_id = ?',
    plantId,
    customerId,
  );
  if (!row) throw new ToolError('Planta não encontrada entre as plantas deste cliente.');
  return { ...row };
}

/** Número local (sem 55) e a variante com o 9 que a Meta às vezes omite. */
export function localPhoneCandidates(phone: string): string[] {
  const d = phone.replace(/\D/g, '');
  const local = (d.length === 12 || d.length === 13) && d.startsWith('55') ? d.slice(2) : d;
  const out = [local];
  if (local.length === 10 && /[6-9]/.test(local[2]!)) out.push(`${local.slice(0, 2)}9${local.slice(2)}`);
  if (local.length === 11 && local[2] === '9') out.push(`${local.slice(0, 2)}${local.slice(3)}`);
  return out;
}

/**
 * Contato do WhatsApp que já existe para este telefone, com ou sem o nono dígito.
 * O `phone` dele é o wa_id que a Meta informou ao receber uma mensagem; muitos
 * números brasileiros continuam sem o 9 ali, e só esse formato cai na mesma
 * conversa (e na janela de 24 h) que o cliente abriu. Prefere o que falou por último.
 */
export function findWaContactByPhone(
  db: DB,
  phone: string,
): { id: number; phone: string; customerId: number | null } | undefined {
  const candidates = localPhoneCandidates(phone).map((local) => `55${local}`);
  return get<{ id: number; phone: string; customerId: number | null }>(
    db,
    `SELECT id, phone, customer_id AS customerId FROM wa_contacts
      WHERE phone IN (${candidates.map(() => '?').join(', ')})
      ORDER BY last_inbound_at IS NULL, last_inbound_at DESC, id DESC
      LIMIT 1`,
    ...candidates,
  );
}

/** Liga uma foto (caminho no disco) à planta, uma vez só. */
function linkPhoto(db: DB, plantId: number, media: string, waMessageId: string | null): number {
  const existing = get<{ id: number }>(db, 'SELECT id FROM plant_photos WHERE plant_id = ? AND media_path = ?', plantId, media);
  if (existing) return existing.id;
  return Number(
    run(db, 'INSERT INTO plant_photos (plant_id, media_path, wa_message_id, created_at) VALUES (?, ?, ?, ?)', plantId, media, waMessageId, nowISO())
      .lastInsertRowid,
  );
}

/** Fotos desta rodada (a atual e as recentes enviadas junto) ligadas à planta; devolve o id da primeira. */
function linkCurrentPhotos(ctx: ToolContext, plantId: number): number | null {
  const paths = ctx.inbound?.mediaPaths?.length ? ctx.inbound.mediaPaths : ctx.inbound?.mediaPath ? [ctx.inbound.mediaPath] : [];
  let first: number | null = null;
  for (const media of paths) {
    const id = linkPhoto(ctx.db, plantId, media, media === ctx.inbound?.mediaPath ? ctx.inbound.waMessageId : null);
    first ??= id;
  }
  return first;
}

function addRecord(
  db: DB,
  r: { plantId: number; kind: string; title: string; text: string | null; health?: string | null; photoId?: number | null; source: string },
) {
  run(
    db,
    `INSERT INTO plant_records (plant_id, kind, title, text, health, photo_id, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    r.plantId, r.kind, r.title, r.text, r.health ?? null, r.photoId ?? null, r.source, nowISO(),
  );
}

/**
 * Em que ponto do caminho o contato está, calculado do banco (a IA segue isto,
 * não a própria memória): aceite → foto → diagnostico (grátis) → cadastro (só a cidade) → plano → cliente.
 * Quem veio do site já tem cadastro: aceite → planta → diagnostico → plano.
 */
export type NextStep = 'aceite' | 'foto' | 'cadastro' | 'planta' | 'diagnostico' | 'plano' | 'cliente';
export function nextStep(contact: ContactRow, customer: CustomerRow | null, plants: number, hasPhoto = false): NextStep {
  if (!contact.consentAt) return 'aceite';
  if (customer?.status === 'ativo') return 'cliente';
  if (!customer || customer.status === 'cancelado') {
    // Foto primeiro: o anúncio promete "mande uma foto"; o cadastro vem depois do diagnóstico.
    if (!contact.freeDiagnosisAt) return hasPhoto ? 'diagnostico' : 'foto';
    return 'cadastro';
  }
  if (plants === 0) return 'planta';
  if (!contact.freeDiagnosisAt) return 'diagnostico';
  return 'plano';
}

/** Visão do contato que a IA recebe no início de cada conversa e em `ver_contexto`. */
export function contactSnapshot(db: DB, contactId: number) {
  const contact = loadContact(db, contactId);
  const customer = loadCustomer(db, contact);
  const plants = customer
    ? all<object>(
        db,
        `SELECT id, nickname AS apelido, species AS especie, health AS estado, location AS lugar,
                light AS luz, environment AS ambiente, toxicity AS toxicidade
           FROM plants WHERE customer_id = ? ORDER BY id`,
        customer.id,
      ).map((p) => ({ ...p }))
    : [];
  const plan = customer ? PLAN_TABLE[customer.plan] : null;
  const hasPhoto = Boolean(
    get<{ id: number }>(db, `SELECT id FROM wa_messages WHERE contact_id = ? AND direction = 'in' AND type = 'image' LIMIT 1`, contactId),
  );
  return {
    proxima_etapa: nextStep(contact, customer, plants.length, hasPhoto),
    contato: {
      nome_no_whatsapp: contact.profileName,
      etapa: contact.stage,
      consentimento_lgpd: Boolean(contact.consentAt),
      diagnostico_gratis_usado: Boolean(contact.freeDiagnosisAt),
      ja_mandou_foto: hasPhoto,
      com_uma_socia: contact.needsHuman === 1,
    },
    cliente: customer
      ? {
          nome: customer.name,
          cidade: customer.city,
          email_informado: Boolean(customer.email),
          status: customer.status,
          plano: customer.plan,
          ciclo: customer.cycle,
          dia_aviso: 'domingo',
          limite_de_plantas: plan!.maxPlants,
          plantas_cadastradas: plants.length,
        }
      : null,
    plantas: plants,
  };
}

type Handlers = { [K in ToolName]: (ctx: ToolContext, input: z.infer<(typeof S)[K]>) => unknown | Promise<unknown> };

const handlers: Handlers = {
  ver_contexto: (ctx) => contactSnapshot(ctx.db, ctx.contactId),

  registrar_consentimento: (ctx) => {
    const contact = loadContact(ctx.db, ctx.contactId);
    if (contact.consentAt) return { ok: true, ja_registrado: true };
    const last = get<{ payload: string | null }>(
      ctx.db,
      `SELECT payload FROM wa_messages WHERE contact_id = ? AND direction = 'in' ORDER BY id DESC LIMIT 1`,
      ctx.contactId,
    );
    if (last?.payload !== CONSENT_ACCEPT) {
      throw new ToolError('O consentimento só vale com o toque no botão "Aceito". Peça para o cliente tocar no botão.');
    }
    run(ctx.db, 'UPDATE wa_contacts SET consent_at = ? WHERE id = ?', nowISO(), ctx.contactId);
    return { ok: true };
  },

  cadastrar_cliente: (ctx, input) => {
    const { db } = ctx;
    const contact = loadContact(db, ctx.contactId);
    if (!contact.consentAt) throw new ToolError('Falta o consentimento LGPD do contato.');
    const current = loadCustomer(db, contact);
    if (current && current.status !== 'cancelado') {
      return { ok: true, ja_cadastrado: true, cliente_status: current.status, plano: current.plan };
    }
    const name = need(clip(input.nome, 120), 'Nome');
    const city = need(clip(input.cidade, 120), 'Cidade');
    const email = clip(input.email, 200)?.toLowerCase() ?? null;
    if (email !== null && !z.email().safeParse(email).success) throw new ToolError('E-mail inválido: peça para o cliente conferir.');
    const candidates = localPhoneCandidates(contact.phone);
    const now = nowISO();
    const customerId = transaction(db, () => {
      // Quem já se cadastrou pelo site com este número é o mesmo cliente.
      const existing = get<{ id: number }>(
        db,
        `SELECT id FROM customers WHERE whatsapp IN (${candidates.map(() => '?').join(', ')}) AND status != 'cancelado'
          ORDER BY id DESC LIMIT 1`,
        ...candidates,
      );
      const id =
        existing?.id ??
        Number(
          run(
            db,
            `INSERT INTO customers (name, whatsapp, email, city, plan, cycle, notice_day, status, source,
                                    lgpd_consent, lgpd_consent_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, 'vaso', 'mensal', 'dom', 'aguardando_pagamento', 'whatsapp', 1, ?, ?, ?)`,
            name, candidates[0], email, city, contact.consentAt, now, now,
          ).lastInsertRowid,
        );
      // Teste grátis: o plano é escolhido no fim, depois do diagnóstico.
      run(db, `UPDATE wa_contacts SET customer_id = ?, stage = 'teste' WHERE id = ?`, id, contact.id);
      return id;
    });
    return { ok: true, cliente_id_interno: customerId, status: 'teste_gratis', proxima_etapa: 'planta' };
  },

  informar_email: (ctx, input) => {
    const { db } = ctx;
    const customer = requireCustomer(db, loadContact(db, ctx.contactId));
    const email = need(clip(input.email, 200)?.toLowerCase() ?? null, 'E-mail');
    if (!z.email().safeParse(email).success) throw new ToolError('E-mail inválido: peça para o cliente conferir.');
    run(db, 'UPDATE customers SET email = ?, updated_at = ? WHERE id = ?', email, nowISO(), customer.id);
    return { ok: true };
  },

  escolher_plano: (ctx, input) => {
    const { db } = ctx;
    const contact = loadContact(db, ctx.contactId);
    const customer = requireCustomer(db, contact);
    if (customer.status === 'ativo') {
      throw new ToolError('O cliente já tem assinatura ativa. Troca de plano é com uma sócia: chame encaminhar_socia se ele pedir.');
    }
    const plants = get<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM plants WHERE customer_id = ?', customer.id)!.n;
    const plan = PLAN_TABLE[input.plano];
    if (plants > plan.maxPlants) throw new ToolError(`O plano ${plan.name} cobre até ${plan.maxPlants} plantas e o cliente já tem ${plants}.`);
    run(db, 'UPDATE customers SET plan = ?, cycle = ?, updated_at = ? WHERE id = ?', input.plano, input.ciclo, nowISO(), customer.id);
    run(db, `UPDATE wa_contacts SET stage = 'cadastro' WHERE id = ?`, contact.id);
    return {
      ok: true,
      plano: plan.name,
      ciclo: input.ciclo,
      valor: `R$ ${(planPrice(input.plano, input.ciclo) / 100).toFixed(2).replace('.', ',')}`,
      limite_de_plantas: plan.maxPlants,
    };
  },

  cadastrar_planta: (ctx, input) => {
    const { db } = ctx;
    const customer = requireCustomer(db, loadContact(db, ctx.contactId));
    const plan = PLAN_TABLE[customer.plan];
    const nickname = need(clip(input.apelido, 60), 'Apelido');
    const potType = need(clip(input.vaso, 60), 'Vaso');
    const now = nowISO();
    const plantId = transaction(db, () => {
      const n = get<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM plants WHERE customer_id = ?', customer.id)!.n;
      if (customer.status !== 'ativo' && n >= 1) {
        throw new ToolError('O teste grátis cobre 1 planta, e ela já está cadastrada. Para mais plantas, convide a assinar (escolher_plano e link_pagamento).');
      }
      if (n >= plan.maxPlants) {
        const next = smallestPlanFor(n + 1);
        throw new ToolError(
          `Limite do plano ${plan.name}: até ${plan.maxPlants} plantas, e o cliente já tem ${n}. ` +
            (next ? `Para mais plantas, o plano ${next.name} cobre até ${next.maxPlants}; ofereça a troca (uma sócia faz a mudança).` : 'Acima de 40 plantas é sob consulta: encaminhe para uma sócia.'),
        );
      }
      const id = Number(
        run(
          db,
          `INSERT INTO plants (customer_id, nickname, species, light, pot_type, environment, location, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          customer.id, nickname, clip(input.especie, 120), input.luz, potType, input.ambiente, clip(input.lugar, 200), now, now,
        ).lastInsertRowid,
      );
      const photoId = input.usar_foto_atual ? linkCurrentPhotos(ctx, id) : null;
      addRecord(db, { plantId: id, kind: 'cadastro', title: 'Planta cadastrada', text: clip(input.lugar, 200), photoId, source: 'ia' });
      if (input.usar_diagnostico_gratis) {
        const free = get<{ id: number; health: string; toxicity: string; title: string; guidance: string | null; mediaPaths: string }>(
          db,
          `SELECT id, health, toxicity, title, guidance, media_paths AS mediaPaths
             FROM wa_diagnoses WHERE contact_id = ? AND plant_id IS NULL ORDER BY id DESC LIMIT 1`,
          ctx.contactId,
        );
        if (free) {
          let firstPhoto: number | null = null;
          for (const media of JSON.parse(free.mediaPaths) as string[]) firstPhoto ??= linkPhoto(db, id, media, null);
          addRecord(db, { plantId: id, kind: 'diagnostico', title: free.title, text: free.guidance, health: free.health, photoId: firstPhoto, source: 'ia' });
          run(
            db,
            `UPDATE plants SET health = ?, toxicity = CASE WHEN ? = 'incerta' THEN toxicity ELSE ? END WHERE id = ?`,
            free.health, free.toxicity, free.toxicity, id,
          );
          run(db, 'UPDATE wa_diagnoses SET plant_id = ? WHERE id = ?', id, free.id);
        }
      }
      return id;
    });
    if (customer.status === 'ativo') run(db, `UPDATE wa_contacts SET stage = 'cliente' WHERE id = ?`, ctx.contactId);
    return { ok: true, planta_id: plantId, plantas_no_plano: `${plan.name}: até ${plan.maxPlants}` };
  },

  ficha_planta: (ctx, input) => {
    const { db } = ctx;
    const customer = requireCustomer(db, loadContact(db, ctx.contactId));
    ownedPlant(db, customer.id, input.planta_id);
    const plant = get<object>(
      db,
      `SELECT id, nickname AS apelido, species AS especie, light AS luz, environment AS ambiente, pot_type AS vaso,
              location AS lugar, health AS estado, toxicity AS toxicidade, notes AS observacoes, created_at AS cadastrada_em
         FROM plants WHERE id = ?`,
      input.planta_id,
    )!;
    const records = all<object>(
      db,
      `SELECT kind AS tipo, title AS titulo, text AS texto, health AS estado, source AS fonte, created_at AS quando,
              photo_id IS NOT NULL AS com_foto
         FROM plant_records WHERE plant_id = ? ORDER BY id DESC LIMIT 15`,
      input.planta_id,
    ).map((r) => ({ ...r }));
    const photos = get<{ n: number; last: string | null }>(
      db,
      'SELECT COUNT(*) AS n, MAX(created_at) AS last FROM plant_photos WHERE plant_id = ?',
      input.planta_id,
    )!;
    const reminders = all<object>(
      db,
      `SELECT type AS cuidado, next_date AS proxima_data, frequency_days AS a_cada_dias, done_at AS feito_em
         FROM reminders WHERE plant_id = ? ORDER BY next_date`,
      input.planta_id,
    ).map((r) => ({ ...r }));
    return { planta: { ...plant }, fotos: { total: photos.n, ultima: photos.last }, historico: records, lembretes: reminders };
  },

  renomear_planta: (ctx, input) => {
    const { db } = ctx;
    const customer = requireCustomer(db, loadContact(db, ctx.contactId));
    const plant = ownedPlant(db, customer.id, input.planta_id);
    const nickname = need(clip(input.apelido, 60), 'Apelido');
    run(db, 'UPDATE plants SET nickname = ?, updated_at = ? WHERE id = ?', nickname, nowISO(), plant.id);
    return { ok: true, apelido_anterior: plant.nickname, apelido: nickname };
  },

  registrar_diagnostico: (ctx, input) => {
    const { db } = ctx;
    const contact = loadContact(db, ctx.contactId);
    if (!contact.consentAt) throw new ToolError('Falta o consentimento LGPD do contato.');
    const customer = loadCustomer(db, contact);
    const subscribed = customer?.status === 'ativo';
    if (!subscribed && contact.freeDiagnosisAt) {
      throw new ToolError(
        'O diagnóstico grátis deste contato já foi usado e ele ainda não tem assinatura ativa. Não dê um novo diagnóstico: convide para assinar.',
      );
    }
    if (!subscribed) {
      // Teste grátis: foto primeiro. O diagnóstico pode vir antes do cadastro (planta_id null);
      // a planta e as fotos entram na ficha depois, com cadastrar_planta(usar_diagnostico_gratis).
      if (!ctx.inbound?.mediaPaths?.length && !ctx.inbound?.mediaPath) {
        throw new ToolError('Sem foto nesta mensagem: peça a foto da planta inteira com o vaso antes de diagnosticar.');
      }
    }
    // Na dúvida, nunca "segura".
    const toxicity = input.estado === 'analise' && input.toxicidade === 'segura' ? 'incerta' : input.toxicidade;
    const title = need(clip(input.titulo, 120), 'Título');
    const guidance = clip(input.orientacao, 4000);
    const now = nowISO();
    transaction(db, () => {
      if (input.planta_id !== null) {
        if (!customer || customer.status === 'cancelado') throw new ToolError('Planta não encontrada entre as plantas deste cliente.');
        const plant = ownedPlant(db, customer.id, input.planta_id);
        const photoId = linkCurrentPhotos(ctx, plant.id);
        addRecord(db, { plantId: plant.id, kind: 'diagnostico', title, text: guidance, health: input.estado, photoId, source: 'ia' });
        run(
          db,
          `UPDATE plants SET health = ?, toxicity = CASE WHEN ? = 'incerta' THEN toxicity ELSE ? END, updated_at = ? WHERE id = ?`,
          input.estado, toxicity, toxicity, now, plant.id,
        );
      }
      run(
        db,
        `INSERT INTO wa_diagnoses (contact_id, plant_id, health, toxicity, title, guidance, media_paths, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        contact.id,
        input.planta_id,
        input.estado,
        toxicity,
        title,
        guidance,
        JSON.stringify(ctx.inbound?.mediaPaths?.length ? ctx.inbound.mediaPaths : ctx.inbound?.mediaPath ? [ctx.inbound.mediaPath] : []),
        now,
      );
      if (!subscribed) {
        run(
          db,
          `UPDATE wa_contacts SET free_diagnosis_at = ?, stage = CASE WHEN stage = 'novo' THEN 'teste' ELSE stage END WHERE id = ?`,
          now,
          contact.id,
        );
      }
    });
    return { ok: true, toxicidade_registrada: toxicity, diagnostico_gratis: !subscribed };
  },

  definir_cuidados: (ctx, input) => {
    const { db } = ctx;
    const customer = requireCustomer(db, loadContact(db, ctx.contactId));
    const plant = ownedPlant(db, customer.id, input.planta_id);
    const rules: { type: 'rega' | 'adubacao' | 'revisao'; days: number | null; first: number | null; min: number; max: number }[] = [
      { type: 'rega', days: input.rega_a_cada_dias, first: input.rega_proxima_em_dias, min: 1, max: 90 },
      { type: 'adubacao', days: input.adubacao_a_cada_dias, first: input.adubacao_proxima_em_dias, min: 7, max: 365 },
      { type: 'revisao', days: input.revisao_a_cada_dias, first: null, min: 7, max: 90 },
    ];
    for (const r of rules) {
      if (r.days !== null && (r.days < r.min || r.days > r.max)) {
        throw new ToolError(`${r.type}: use entre ${r.min} e ${r.max} dias.`);
      }
      if (r.first !== null && (r.first < 0 || r.first > 365)) throw new ToolError(`${r.type}: a próxima vez deve ser entre 0 e 365 dias.`);
    }
    const today = todayISO();
    const definidos: string[] = [];
    transaction(db, () => {
      for (const r of rules) {
        if (r.days === null) continue;
        const current = get<{ id: number; doneAt: string | null }>(
          db,
          'SELECT id, done_at AS doneAt FROM reminders WHERE plant_id = ? AND type = ? AND frequency_days IS NOT NULL ORDER BY id DESC LIMIT 1',
          plant.id,
          r.type,
        );
        if (current) {
          const next = r.first !== null ? addDays(today, r.first) : addDays(current.doneAt ?? today, r.days);
          run(db, 'UPDATE reminders SET frequency_days = ?, next_date = ? WHERE id = ?', r.days, next, current.id);
        } else {
          run(
            db,
            'INSERT INTO reminders (plant_id, type, next_date, frequency_days, created_at) VALUES (?, ?, ?, ?, ?)',
            plant.id, r.type, addDays(today, r.first ?? r.days), r.days, nowISO(),
          );
        }
        definidos.push(`${r.type} a cada ${r.days} dias`);
      }
    });
    return { ok: true, planta: plant.nickname, definidos };
  },

  pausar_avisos: (ctx, input) => {
    run(ctx.db, 'UPDATE wa_contacts SET paused_notices = ? WHERE id = ?', input.pausar ? 1 : 0, ctx.contactId);
    return { ok: true, avisos_pausados: input.pausar };
  },

  marcar_feito: (ctx, input) => {
    const { db } = ctx;
    const customer = requireCustomer(db, loadContact(db, ctx.contactId));
    const plant = ownedPlant(db, customer.id, input.planta_id);
    const today = todayISO();
    let lembretes = 0;
    transaction(db, () => {
      addRecord(db, {
        plantId: plant.id,
        kind: 'feito',
        title: `Feito: ${input.cuidado}`,
        text: clip(input.observacao, 1000),
        source: 'cliente',
      });
      if (REMINDER_CARE.has(input.cuidado)) {
        const due = all<{ id: number; frequencyDays: number | null; nextDate: string }>(
          db,
          `SELECT id, frequency_days AS frequencyDays, next_date AS nextDate FROM reminders
            WHERE plant_id = ? AND type = ? AND (frequency_days IS NOT NULL OR done_at IS NULL)`,
          plant.id,
          input.cuidado,
        );
        for (const r of due) {
          run(
            db,
            'UPDATE reminders SET done_at = ?, next_date = ? WHERE id = ?',
            today,
            r.frequencyDays ? addDays(today, r.frequencyDays) : r.nextDate,
            r.id,
          );
          lembretes++;
        }
      }
    });
    return { ok: true, lembretes_atualizados: lembretes };
  },

  semana: async (ctx) => {
    const customer = requireCustomer(ctx.db, loadContact(ctx.db, ctx.contactId));
    const plan = await loadWeekPlan(ctx.db, ctx.weather, customer.id, todayISO());
    return {
      de: plan.from,
      ate: plan.to,
      cidade: plan.city,
      com_previsao: plan.hasWeather,
      dias: plan.days.map((d) => ({
        data: d.date,
        dia: d.weekday,
        tempo: d.weather ? `${d.weather.kind}, máx ${d.weather.tMax}°, mín ${d.weather.tMin}°, chuva ${d.weather.rainMm} mm` : null,
        cuidados: d.tasks.map((t) => ({ planta_id: t.plantId, planta: t.plant, fazer: t.label, como: t.note, por_que: t.why, atrasado: t.overdue })),
      })),
    };
  },

  link_pagamento: async (ctx) => {
    const { db } = ctx;
    const customer = requireCustomer(db, loadContact(db, ctx.contactId));
    if (customer.status === 'ativo') return { ok: true, ja_pago: true };
    const { url } = await ctx.payment.createCheckout({
      customerId: customer.id,
      name: customer.name,
      email: customer.email,
      whatsapp: customer.whatsapp,
      plan: customer.plan,
      cycle: customer.cycle,
      amountCents: planPrice(customer.plan, customer.cycle),
    });
    return url
      ? { ok: true, link: url }
      : { ok: false, aviso: 'O link de pagamento ainda não está configurado. Diga que uma sócia envia o link em breve.' };
  },

  encaminhar_socia: (ctx, input) => {
    run(
      ctx.db,
      'UPDATE wa_contacts SET needs_human = 1, handoff_reason = ? WHERE id = ?',
      clip(input.motivo, 300) ?? 'sem motivo',
      ctx.contactId,
    );
    return { ok: true, aviso: 'Uma sócia vai assumir esta conversa. Avise o cliente com uma frase curta e não faça mais perguntas.' };
  },
};

export const CONSENT_ACCEPT = 'lgpd_aceito';
export const CONSENT_DECLINE = 'lgpd_recusa';

/** Executor amarrado a um contato. O modelo nunca escolhe de quem são os dados. */
export function createToolExecutor(ctx: ToolContext): ToolExecutor {
  return async (name, input) => {
    if (!(name in S)) return { ok: false, content: JSON.stringify({ erro: `Ferramenta desconhecida: ${name}` }) };
    const key = name as ToolName;
    const parsed = S[key].safeParse(input);
    if (!parsed.success) {
      return { ok: false, content: JSON.stringify({ erro: 'Entrada inválida.', detalhes: parsed.error.issues.map((i) => i.message) }) };
    }
    try {
      const handler = handlers[key] as (c: ToolContext, i: unknown) => unknown;
      const result = await handler(ctx, parsed.data);
      return { ok: true, content: JSON.stringify(result) };
    } catch (err) {
      if (err instanceof ToolError) return { ok: false, content: JSON.stringify({ erro: err.message }) };
      throw err;
    }
  };
}
