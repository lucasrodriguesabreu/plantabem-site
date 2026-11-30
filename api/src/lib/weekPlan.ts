import { all, type DB } from '../db.ts';
import type { DayForecast, WeatherService } from '../services/weather.ts';
import { addDays } from './dates.ts';

/**
 * A semana dia a dia: junta a rotina de cada planta (lembretes) com a previsão do tempo
 * da cidade do cliente e diz, para cada um dos 7 dias, o que fazer com cada planta.
 * É a mesma semana no WhatsApp (depois do cadastro da planta e no aviso de domingo)
 * e na área do cliente. As regras do clima ficam aqui, num lugar só.
 */

export type WeatherKind = 'sol' | 'nublado' | 'chuva' | 'calor' | 'frio';
/** rega/adubacao/revisao vêm da rotina; sol, frio e chuva vêm da previsão. */
export type PlanCare = 'rega' | 'adubacao' | 'revisao' | 'sol' | 'frio' | 'chuva';

export interface PlanTask {
  reminderId: number | null;
  plantId: number;
  plant: string;
  care: PlanCare;
  label: string;
  note: string | null;
  why: string;
  overdue: boolean;
}

export interface PlanDay {
  date: string;
  weekday: string; // "segunda-feira"
  short: string; // "seg"
  weather: { kind: WeatherKind; tMax: number; tMin: number; rainMm: number; rainProb: number } | null;
  tasks: PlanTask[];
}

export interface WeekPlan {
  city: string;
  from: string;
  to: string;
  hasWeather: boolean;
  /** Teste grátis: só os primeiros dias; a semana completa é para quem assina. */
  trial: boolean;
  plants: { id: number; nickname: string }[];
  days: PlanDay[];
}

export interface PlanPlant {
  id: number;
  nickname: string;
  light: string;
  environment: string;
  potType: string;
}

export interface PlanReminder {
  id: number;
  plantId: number;
  type: string;
  nextDate: string;
  frequencyDays: number | null;
}

/** Quantos dias o teste grátis enxerga (decisão de 25/11/2026: a semana completa é o produto pago). */
export const TRIAL_DAYS = 3;
/** Previsão confiável o bastante para mudar a rega (não regar, adiantar): hoje e os 2 dias seguintes. */
export const RELIABLE_DAYS = 3;
export const HOT_C = 32;
export const COLD_C = 8;
export const RAIN_MM = 5;

const WEEKDAY = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

const dow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
export const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export function weatherKind(f: DayForecast): WeatherKind {
  if (f.rainMm >= 2 || (f.rainProb >= 70 && f.rainMm >= 0.5)) return 'chuva';
  if (f.tMax >= HOT_C) return 'calor';
  if (f.tMin <= COLD_C) return 'frio';
  if ([2, 3, 45, 48].includes(f.code) || f.code >= 51) return 'nublado';
  return 'sol';
}

function routineTask(p: PlanPlant, r: PlanReminder, overdue: boolean): PlanTask {
  const every = r.frequencyDays ? `Rotina: a cada ${r.frequencyDays} dias.` : 'Cuidado combinado na conversa.';
  const late = overdue ? ` Estava marcado para ${ddmm(r.nextDate)}.` : '';
  const base = { reminderId: r.id, plantId: p.id, plant: p.nickname, overdue, why: `${every}${late}` };
  if (r.type === 'rega') {
    // Rega por calendário afoga planta de vaso: o cuidado é conferir a terra antes.
    const semFuro = /sem furo/i.test(p.potType);
    return {
      ...base,
      care: 'rega',
      label: 'regar se a terra estiver seca',
      note: semFuro ? 'devagar, sem encharcar: o vaso não tem furo' : 'até a água sair pelo furo do vaso',
      why: `Toque a terra com o dedo: se ainda estiver úmida, espere mais um dia. ${base.why}`,
    };
  }
  if (r.type === 'adubacao') return { ...base, care: 'adubacao', label: 'adubar', note: 'com a terra úmida, logo depois de regar' };
  return { ...base, care: 'revisao', label: 'olhar folhas e pragas', note: 'frente e verso das folhas e a base do caule' };
}

/** Monta os 7 dias a partir de `today`. Função pura: os testes chamam direto. */
export function buildWeekPlan(input: {
  today: string;
  city: string;
  plants: PlanPlant[];
  reminders: PlanReminder[];
  forecast: DayForecast[] | null;
  days?: number;
  trial?: boolean;
}): WeekPlan {
  const n = input.days ?? 7;
  const last = addDays(input.today, n - 1);
  const fc = new Map((input.forecast ?? []).map((f) => [f.date, f]));
  const plants = new Map(input.plants.map((p) => [p.id, p]));

  const days: PlanDay[] = Array.from({ length: n }, (_, i) => {
    const date = addDays(input.today, i);
    const f = fc.get(date);
    return {
      date,
      weekday: WEEKDAY[dow(date)]!,
      short: SHORT[dow(date)]!,
      weather: f ? { kind: weatherKind(f), tMax: f.tMax, tMin: f.tMin, rainMm: Math.round(f.rainMm), rainProb: f.rainProb } : null,
      tasks: [],
    };
  });
  const dayOf = (date: string) => days.find((d) => d.date === date);

  for (const r of input.reminders) {
    const p = plants.get(r.plantId);
    if (!p) continue;
    let date = r.nextDate;
    if (date < input.today) {
      // atrasado: entra hoje; com rotina, as próximas seguem a partir de hoje
      dayOf(input.today)!.tasks.push(routineTask(p, r, true));
      if (!r.frequencyDays) continue;
      date = addDays(input.today, r.frequencyDays);
    }
    for (; date <= last; date = r.frequencyDays ? addDays(date, r.frequencyDays) : '9999-12-31') {
      let day = dayOf(date)!;
      let task = routineTask(p, r, false);
      const reliable = days.indexOf(day) < RELIABLE_DAYS;
      if (r.type === 'rega' && reliable) {
        const w = day.weather;
        const before = dayOf(addDays(date, -1));
        if (p.environment === 'fora' && w && w.rainMm >= RAIN_MM) {
          task = { ...task, care: 'chuva', label: 'não regar', note: 'a chuva rega por você', why: `${w.rainMm} mm de chuva previstos. ${task.why}` };
        } else if (before && before.weather && before.weather.tMax >= HOT_C && (r.frequencyDays ?? 0) >= 5) {
          day = before;
          task = { ...task, why: `Adiantada um dia por causa do calor (${before.weather.tMax}°). ${task.why}` };
        }
      }
      day.tasks.push(task);
      if (!r.frequencyDays) break;
    }
  }

  for (const day of days) {
    const w = day.weather;
    if (!w) continue;
    for (const p of input.plants) {
      if (w.tMax >= HOT_C && p.light !== 'sombra') {
        const note = p.light === 'sol_direto' ? 'das 11 h às 15 h, ou fazer uma sombra' : 'afastar do vidro e do sol da tarde';
        day.tasks.push({ reminderId: null, plantId: p.id, plant: p.nickname, care: 'sol', label: 'tirar do sol forte', note, why: `${w.tMax}° previstos: o sol forte queima as folhas.`, overdue: false });
      }
      if (w.tMin <= COLD_C && p.environment === 'fora') {
        day.tasks.push({ reminderId: null, plantId: p.id, plant: p.nickname, care: 'frio', label: 'proteger do frio', note: 'levar para dentro ou cobrir à noite', why: `Mínima de ${w.tMin}° prevista.`, overdue: false });
      }
    }
  }

  const order: PlanCare[] = ['rega', 'chuva', 'sol', 'frio', 'adubacao', 'revisao'];
  for (const d of days) d.tasks.sort((a, b) => a.plant.localeCompare(b.plant, 'pt-BR') || order.indexOf(a.care) - order.indexOf(b.care));

  return {
    city: input.city,
    from: input.today,
    to: last,
    hasWeather: fc.size > 0,
    trial: input.trial ?? false,
    plants: input.plants.map((p) => ({ id: p.id, nickname: p.nickname })),
    days,
  };
}

/** Lê do banco as plantas (todas, ou só as pedidas) e a rotina do cliente, busca o clima e monta a semana. */
export async function loadWeekPlan(
  db: DB,
  weather: WeatherService | undefined,
  customerId: number,
  today: string,
  opts: { plantIds?: number[]; city?: string } = {},
  // Quem não assina vê só os primeiros dias (TRIAL_DAYS).
): Promise<WeekPlan> {
  const customer = all<{ city: string; status: string }>(db, 'SELECT city, status FROM customers WHERE id = ?', customerId)[0];
  const city = opts.city ?? customer?.city ?? '';
  const trial = customer?.status !== 'ativo';
  const ids = opts.plantIds?.length ? opts.plantIds : null;
  const filter = ids ? ` AND id IN (${ids.map(() => '?').join(', ')})` : '';
  const plants = all<PlanPlant>(
    db,
    `SELECT id, nickname, light, environment, pot_type AS potType FROM plants WHERE customer_id = ?${filter} ORDER BY id`,
    customerId,
    ...(ids ?? []),
  );
  const reminders = plants.length
    ? all<PlanReminder>(
        db,
        `SELECT id, plant_id AS plantId, type, next_date AS nextDate, frequency_days AS frequencyDays FROM reminders
          WHERE plant_id IN (${plants.map(() => '?').join(', ')}) AND (frequency_days IS NOT NULL OR done_at IS NULL)
          ORDER BY next_date, id`,
        ...plants.map((p) => p.id),
      )
    : [];
  const forecast = weather && city ? await weather.forecast(city, 7) : null;
  return buildWeekPlan({ today, city, plants, reminders, forecast, trial, days: trial ? TRIAL_DAYS : 7 });
}

const ICON: Record<WeatherKind, string> = { sol: '☀️', nublado: '⛅', chuva: '🌧️', calor: '🌡️', frio: '❄️' };

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const taskText = (t: PlanTask) => `${t.label}${t.note ? ` (${t.note})` : ''}${t.overdue ? ', atrasado' : ''}`;
const MAX_LINES_PER_DAY = 6;

/**
 * A semana em texto de WhatsApp, um dia por bloco.
 * Com uma planta só: "*Segunda-feira, 24/11* ☀️ 31°: regar, até a água sair pelo furo do vaso".
 * Com várias: o dia em uma linha e uma linha por planta.
 */
export function weekPlanLines(plan: WeekPlan): string {
  const single = plan.plants.length <= 1;
  return plan.days.map((d) => dayLine(d, single)).join('\n');
}

/** Um dia no mesmo formato da semana ("nada a fazer" quando não há cuidado). */
export function dayLine(d: PlanDay, single: boolean): string {
  const head = `*${cap(d.weekday)}, ${ddmm(d.date)}*${d.weather ? ` ${ICON[d.weather.kind]} ${d.weather.tMax}°` : ''}`;
  if (!d.tasks.length) return `${head}: nada a fazer`;
  if (single) return `${head}: ${d.tasks.map(taskText).join('; ')}`;
  const lines = d.tasks.slice(0, MAX_LINES_PER_DAY).map((t) => `• ${t.plant}: ${taskText(t)}`);
  const more = d.tasks.length - MAX_LINES_PER_DAY;
  if (more > 0) lines.push(`• e mais ${more} na sua área`);
  return `${head}\n${lines.join('\n')}`;
}

/** Os cuidados de um dia em uma linha só, para o parâmetro do modelo da Meta (sem quebra de linha). */
export function daySummary(d: PlanDay, max = 900): string {
  const text = d.tasks.map((t) => `${t.plant}: ${taskText(t)}`).join('; ').replace(/\s+/g, ' ');
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Diz de onde veio o clima, ou que ele não veio (a promessa da oferta não falha em silêncio). */
export function weatherLine(plan: WeekPlan): string {
  if (plan.hasWeather) return `Com a previsão do tempo para ${plan.city}.`;
  if (plan.city) return `Não consegui a previsão do tempo de ${plan.city} agora: estes cuidados seguem a rotina de cada planta.`;
  return '';
}

/** Uma linha só, para o parâmetro do modelo da Meta (sem quebra de linha). */
export function weekPlanSummary(plan: WeekPlan, max = 900): string {
  const parts = plan.days
    .filter((d) => d.tasks.length)
    .map((d) => `${d.short} ${ddmm(d.date)}: ${d.tasks.map((t) => `${t.plant} ${t.label}`).join(', ')}`);
  if (!parts.length) return 'nenhum cuidado marcado esta semana; mande uma foto nova das plantas para eu acompanhar';
  const text = parts.join('; ').replace(/\s+/g, ' ');
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
