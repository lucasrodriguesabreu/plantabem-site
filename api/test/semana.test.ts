import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, test } from 'node:test';
import { addDays } from '../src/lib/dates.ts';
import { buildWeekPlan, dayNames, joinNames, weekPlanLines, weekPlanSummary, type PlanPlant, type PlanReminder } from '../src/lib/weekPlan.ts';
import { DAY_TEMPLATES, WEEK_TEMPLATE, dayTemplate, weekTemplate } from '../src/services/templates.ts';
import { OpenMeteoWeather, parseCity, type DayForecast } from '../src/services/weather.ts';

const README = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');

// Domingo, 22/11/2026.
const TODAY = '2026-11-22';
const day = (date: string, tMax: number, extra: Partial<DayForecast> = {}): DayForecast => ({ date, tMax, tMin: 18, rainMm: 0, rainProb: 0, code: 0, ...extra });
const FORECAST = [
  day('2026-11-22', 29),
  day('2026-11-23', 31),
  day('2026-11-24', 33), // calor
  day('2026-11-25', 27, { code: 3 }),
  day('2026-11-26', 22, { rainMm: 12, rainProb: 90, code: 63 }), // chuva
  day('2026-11-27', 24, { code: 3 }),
  day('2026-11-28', 28),
];
const costela: PlanPlant = { id: 1, nickname: 'Costela', light: 'meia_sombra', environment: 'dentro', potType: 'plástico com furo' };
const samambaia: PlanPlant = { id: 2, nickname: 'Samambaia', light: 'sombra', environment: 'fora', potType: 'cerâmica sem furo' };
const rem = (id: number, plantId: number, type: string, nextDate: string, frequencyDays: number | null): PlanReminder => ({ id, plantId, type, nextDate, frequencyDays });

describe('a semana dia a dia', () => {
  test('sete dias a partir de hoje, com o dia da semana e o tempo', () => {
    const plan = buildWeekPlan({ today: TODAY, city: 'São Paulo', plants: [costela], reminders: [], forecast: FORECAST });
    assert.equal(plan.days.length, 7);
    assert.deepEqual(plan.days.map((d) => d.short), ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']);
    assert.equal(plan.days[0]!.weekday, 'domingo');
    assert.deepEqual(plan.days.map((d) => d.weather!.kind), ['sol', 'sol', 'calor', 'nublado', 'chuva', 'nublado', 'sol']);
    assert.equal(plan.to, '2026-11-28');
  });

  test('a rotina se repete na semana e o atrasado entra hoje', () => {
    const plan = buildWeekPlan({ today: TODAY, city: 'SP', plants: [costela], reminders: [rem(1, 1, 'rega', '2026-11-20', 3)], forecast: null });
    const regas = plan.days.filter((d) => d.tasks.some((t) => t.care === 'rega')).map((d) => d.date);
    assert.deepEqual(regas, ['2026-11-22', '2026-11-25', '2026-11-28']);
    assert.equal(plan.days[0]!.tasks[0]!.overdue, true);
    assert.match(plan.days[0]!.tasks[0]!.why, /Estava marcado para 20\/11/);
    assert.equal(plan.hasWeather, false);
  });

  test('calor: tirar do sol quem pega sol, e a rega do dia seguinte é adiantada', () => {
    const plan = buildWeekPlan({ today: TODAY, city: 'SP', plants: [costela, samambaia], reminders: [rem(1, 1, 'rega', '2026-11-25', 7)], forecast: FORECAST });
    const ter = plan.days[2]!;
    assert.ok(ter.tasks.some((t) => t.plant === 'Costela' && t.care === 'sol' && /afastar do vidro/.test(t.note!)));
    assert.ok(!ter.tasks.some((t) => t.plant === 'Samambaia' && t.care === 'sol'), 'planta de sombra não precisa');
    // Quarta é o 4º dia: longe demais para a previsão mudar a rega.
    assert.ok(plan.days[3]!.tasks.some((t) => t.care === 'rega'), 'a rega de quarta fica na quarta');

    const hotTomorrow = FORECAST.map((f, i) => (i === 1 ? { ...f, tMax: 34 } : f));
    const soon = buildWeekPlan({ today: TODAY, city: 'SP', plants: [costela], reminders: [rem(1, 1, 'rega', '2026-11-24', 7)], forecast: hotTomorrow });
    const rega = soon.days[1]!.tasks.find((t) => t.care === 'rega');
    assert.ok(rega, 'a rega de terça passou para segunda, dia de 34°');
    assert.match(rega!.why, /Adiantada um dia por causa do calor \(34°\)/);
    assert.match(rega!.why, /Toque a terra com o dedo/);
    assert.ok(!soon.days[2]!.tasks.some((t) => t.care === 'rega'));
  });

  test('chuva: planta de fora não precisa regar nos primeiros dias; vaso sem furo pede rega com cuidado', () => {
    const rainTomorrow = FORECAST.map((f, i) => (i === 1 ? { ...f, rainMm: 12, rainProb: 90, code: 63 } : f));
    const plan = buildWeekPlan({
      today: TODAY,
      city: 'SP',
      plants: [samambaia],
      reminders: [rem(1, 2, 'rega', '2026-11-23', 3), rem(2, 2, 'rega', '2026-11-22', null)],
      forecast: rainTomorrow,
    });
    const seg = plan.days[1]!.tasks[0]!;
    assert.equal(seg.care, 'chuva');
    assert.equal(seg.label, 'não regar');
    assert.match(seg.why, /12 mm de chuva/);
    assert.match(plan.days[0]!.tasks[0]!.note!, /o vaso não tem furo/);
    // A chuva de quinta (5º dia) não cancela a rega: a previsão ainda pode mudar.
    const late = buildWeekPlan({ today: TODAY, city: 'SP', plants: [samambaia], reminders: [rem(1, 2, 'rega', '2026-11-26', 7)], forecast: FORECAST });
    assert.equal(late.days[4]!.tasks[0]!.care, 'rega');
  });

  test('frio: proteger a planta de fora', () => {
    const cold = FORECAST.map((f, i) => (i === 1 ? { ...f, tMin: 6 } : f));
    const plan = buildWeekPlan({ today: TODAY, city: 'Curitiba', plants: [samambaia, costela], reminders: [], forecast: cold });
    assert.deepEqual(plan.days[1]!.tasks.map((t) => [t.plant, t.care]), [['Samambaia', 'frio']]);
  });

  test('texto de WhatsApp: um bloco por dia, um cuidado por linha, plantas juntas no mesmo cuidado', () => {
    const one = buildWeekPlan({ today: TODAY, city: 'SP', plants: [costela], reminders: [rem(1, 1, 'rega', TODAY, 7), rem(2, 1, 'adubacao', '2026-11-27', 30)], forecast: FORECAST });
    const blocks = weekPlanLines(one).split('\n\n');
    assert.equal(blocks[0], '*Domingo, 22/11* ☀️ 29°\n💧 Regar se a terra estiver seca (até a água sair pelo furo do vaso)');
    assert.equal(blocks[1], '*Terça-feira, 24/11* 🌡️ 33°\n☀️ Tirar do sol forte (afastar do vidro e do sol da tarde)');
    assert.match(blocks.at(-2)!, /^\*Sexta-feira, 27\/11\* ⛅ 24°\n🌱 Adubar/);
    assert.equal(blocks.at(-1), 'Nos outros dias, nada a fazer.');

    const two = buildWeekPlan({ today: TODAY, city: 'SP', plants: [costela, samambaia], reminders: [rem(1, 1, 'rega', TODAY, 7), rem(2, 2, 'rega', TODAY, 7)], forecast: null });
    const text = weekPlanLines(two);
    assert.match(text, /^\*Domingo, 22\/11\*\n💧 Regar se a terra estiver seca: Costela \(até a água sair pelo furo do vaso\)\n💧 Regar se a terra estiver seca: Samambaia \(devagar/);
    assert.equal(weekPlanSummary(two), '💧 Regar se a terra estiver seca: Costela e Samambaia (domingo)');
  });

  test('dias em poucas palavras e nomes que não crescem sem limite', () => {
    const plan = buildWeekPlan({ today: TODAY, city: '', plants: [], reminders: [], forecast: null });
    assert.equal(dayNames(plan, [0, 1, 2, 3, 4, 5, 6]), 'todos os dias');
    assert.equal(dayNames(plan, [1, 2, 3, 4, 5]), 'segunda a sexta');
    assert.equal(dayNames(plan, [1, 2]), 'segunda e terça');
    assert.equal(dayNames(plan, [0, 2, 3, 4, 6]), 'domingo, terça a quinta e sábado');
    assert.equal(joinNames(['A', 'B', 'C', 'D', 'E'], 4), 'A, B, C e mais 2');
  });

  test('modelos da Meta: um bloco por assunto, parâmetros em uma linha e texto dentro do limite', () => {
    const hot = FORECAST.map((f) => ({ ...f, tMax: 34 }));
    const many = Array.from({ length: 40 }, (_, i) => ({ ...costela, id: i + 1, nickname: `Planta com nome comprido ${i}` }));
    const reminders = many.flatMap((p, i) => [rem(i * 3 + 1, p.id, 'rega', addDays(TODAY, i % 7), 3), rem(i * 3 + 2, p.id, 'adubacao', TODAY, 30), rem(i * 3 + 3, p.id, 'revisao', TODAY, 7)]);
    const big = buildWeekPlan({ today: TODAY, city: 'SP', plants: many, reminders, forecast: hot });
    for (const m of [weekTemplate('Maria', big)!, dayTemplate('Maria', big.days[0]!)!]) {
      assert.ok(m.text.length <= 1024, `${m.name}: ${m.text.length} caracteres`);
      for (const p of m.params) assert.ok(p.length > 0 && !/[\n\t]| {4}/.test(p), p);
      assert.doesNotMatch(m.text, /\{\{/);
    }
    for (const t of [WEEK_TEMPLATE, ...DAY_TEMPLATES]) {
      assert.doesNotMatch(t.body, /^\{\{|\}\}$/, 'a Meta recusa modelo que começa ou termina com variável');
      // O README é de onde se copia o texto para a Meta: tem de ser igual ao do código.
      assert.ok(README.includes(`\n${t.body}\n`), `README sem o texto de ${t.name}`);
    }

    const small = buildWeekPlan({ today: TODAY, city: 'SP', plants: [costela, samambaia], reminders: [rem(1, 1, 'rega', TODAY, 7), rem(2, 2, 'rega', TODAY, 7)], forecast: null });
    const week = weekTemplate('Maria', small)!;
    assert.deepEqual(week.params, ['Maria', '22/11 a 28/11', 'Costela e Samambaia (domingo)', 'nada nesta semana', 'nada nesta semana', 'nada nesta semana']);
    assert.match(week.text, /\n\n💧 \*Rega, só se a terra estiver seca\*\nCostela e Samambaia \(domingo\)\n\n/);
    assert.equal(weekTemplate('Maria', buildWeekPlan({ today: TODAY, city: '', plants: [costela], reminders: [], forecast: null })), null);
  });
});

describe('previsão do tempo (Open-Meteo, sem rede)', () => {
  test('cidade com UF', () => {
    assert.deepEqual(parseCity('Campinas, SP'), { name: 'Campinas', state: 'São Paulo' });
    assert.deepEqual(parseCity('Porto Alegre - RS'), { name: 'Porto Alegre', state: 'Rio Grande do Sul' });
    assert.deepEqual(parseCity('Recife'), { name: 'Recife', state: null });
  });

  test('procura a cidade no estado certo, lê a previsão e guarda em cache', async () => {
    const calls: URL[] = [];
    const fetchFn = (async (input: URL) => {
      calls.push(input);
      const body = input.pathname.endsWith('/search')
        ? { results: [{ latitude: 1, longitude: 1, admin1: 'Goiás' }, { latitude: -22.9, longitude: -47.06, admin1: 'São Paulo' }] }
        : {
            daily: {
              time: ['2026-11-22', '2026-11-23'],
              temperature_2m_max: [29.4, 33.6],
              temperature_2m_min: [18.2, 20.1],
              precipitation_sum: [0, 7.5],
              precipitation_probability_max: [10, 80],
              weather_code: [1, 61],
            },
          };
      return new Response(JSON.stringify(body), { status: 200 });
    }) as unknown as typeof fetch;
    const w = new OpenMeteoWeather({ fetchFn });
    const days = await w.forecast('Campinas, SP');
    assert.deepEqual(days![1], { date: '2026-11-23', tMax: 34, tMin: 20, rainMm: 7.5, rainProb: 80, code: 61 });
    assert.equal(calls[1]!.searchParams.get('latitude'), '-22.9');
    assert.equal(calls[1]!.searchParams.get('timezone'), 'America/Sao_Paulo');
    await w.forecast('Campinas, SP');
    assert.equal(calls.length, 2, 'segunda consulta sai do cache');
  });

  test('falha na previsão devolve null (a semana segue sem o clima)', async () => {
    const w = new OpenMeteoWeather({ fetchFn: (async () => new Response('erro', { status: 500 })) as unknown as typeof fetch });
    const warn = console.warn;
    console.warn = () => {};
    try {
      assert.equal(await w.forecast('Campinas'), null);
    } finally {
      console.warn = warn;
    }
  });
});
