import { careGroups, careLine, weekByCare, ddmm, type PlanDay, type WeekPlan } from '../lib/weekPlan.ts';

/**
 * Modelos da Meta com um assunto por bloco.
 *
 * A Meta não aceita quebra de linha dentro de um parâmetro, então a separação tem de estar no
 * texto fixo do modelo: cada bloco recebe o seu parâmetro, sempre em uma linha.
 * O texto (`body`) precisa ser cadastrado IGUAL no Gerenciador do WhatsApp (README, "Modelos de
 * mensagem"). Enquanto um deles não estiver aprovado, o envio cai no modelo antigo (`noticeTemplate`,
 * `dayAlertTemplate`), então publicar o código antes da aprovação não deixa ninguém sem aviso.
 */

export interface TemplateMessage {
  name: string;
  params: string[];
  /** O texto que o cliente vê, para gravar na conversa. */
  text: string;
}

const REPLY_WEEK = 'Responda a esta mensagem quando concluir algum deles.';

export const WEEK_TEMPLATE = {
  name: 'semana_por_cuidado',
  body: [
    'Olá, {{1}}. Estes são os cuidados agendados na sua assinatura Plantabem para a semana de {{2}}:',
    '💧 *Rega, só se a terra estiver seca*\n{{3}}',
    '⛅ *Sol, frio e chuva*\n{{4}}',
    '🌱 *Adubação*\n{{5}}',
    '🔎 *Olhar folhas e pragas*\n{{6}}',
    REPLY_WEEK,
  ].join('\n\n'),
} as const;

/** Um modelo por quantidade de cuidados do dia, para cada cuidado ter o seu bloco. */
export const DAY_TEMPLATES = [
  {
    name: 'cuidado_do_dia_1',
    body: 'Olá, {{1}}. Este é o cuidado agendado para hoje na sua assinatura Plantabem:\n\n{{2}}\n\nResponda a esta mensagem quando concluir.',
  },
  {
    name: 'cuidado_do_dia_2',
    body: `Olá, {{1}}. Estes são os cuidados agendados para hoje na sua assinatura Plantabem:\n\n{{2}}\n\n{{3}}\n\n${REPLY_WEEK}`,
  },
  {
    name: 'cuidado_do_dia_3',
    body: `Olá, {{1}}. Estes são os cuidados agendados para hoje na sua assinatura Plantabem:\n\n{{2}}\n\n{{3}}\n\n{{4}}\n\n${REPLY_WEEK}`,
  },
] as const;

/** Regras da Meta para um parâmetro: uma linha só e nunca vazio. O limite mantém o total abaixo de 1024. */
function param(s: string, max: number): string {
  const line = s.replace(/\s+/g, ' ').trim() || '-';
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

export function fillTemplate(body: string, params: string[]): string {
  return body.replace(/\{\{(\d+)\}\}/g, (_, n) => params[Number(n) - 1] ?? '');
}

function message(t: { name: string; body: string }, params: string[]): TemplateMessage {
  return { name: t.name, params, text: fillTemplate(t.body, params) };
}

/** O aviso de domingo, um bloco por tipo de cuidado. Nulo quando a semana não tem nada marcado. */
export function weekTemplate(firstName: string, plan: WeekPlan): TemplateMessage | null {
  if (!plan.days.some((d) => d.tasks.length)) return null;
  const w = weekByCare(plan);
  return message(WEEK_TEMPLATE, [
    param(firstName, 40),
    `${ddmm(plan.from)} a ${ddmm(plan.to)}`,
    ...[w.rega, w.clima, w.adubacao, w.revisao].map((s) => param(s || 'nada nesta semana', 150)),
  ]);
}

/** O lembrete do dia, um bloco por cuidado. Acima de três cuidados, o último bloco junta o resto. */
export function dayTemplate(firstName: string, day: PlanDay): TemplateMessage | null {
  const lines = careGroups(day.tasks).map((g) => careLine(g));
  if (!lines.length) return null;
  const last = DAY_TEMPLATES.length;
  const slots = lines.length > last ? [...lines.slice(0, last - 1), lines.slice(last - 1).join(' · ')] : lines;
  return message(DAY_TEMPLATES[slots.length - 1]!, [param(firstName, 40), ...slots.map((s) => param(s, 240))]);
}
