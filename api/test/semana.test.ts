import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { buildWeekPlan, weekPlanLines, weekPlanSummary, type PlanPlant, type PlanReminder } from '../src/lib/weekPlan.ts';
import { OpenMeteoWeather, parseCity, type DayForecast } from '../src/services/weather.ts';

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

  test('texto de WhatsApp: uma linha por dia com uma planta; bloco por dia com várias', () => {
    const one = buildWeekPlan({ today: TODAY, city: 'SP', plants: [costela], reminders: [rem(1, 1, 'rega', TODAY, 7), rem(2, 1, 'adubacao', '2026-11-27', 30)], forecast: FORECAST });
    const lines = weekPlanLines(one).split('\n');
    assert.equal(lines.length, 7);
    assert.equal(lines[0], '*Domingo, 22/11* ☀️ 29°: regar se a terra estiver seca (até a água sair pelo furo do vaso)');
    assert.equal(lines[1], '*Segunda-feira, 23/11* ☀️ 31°: nada a fazer');
    assert.equal(lines[2], '*Terça-feira, 24/11* 🌡️ 33°: tirar do sol forte (afastar do vidro e do sol da tarde)');
    assert.match(lines[5]!, /^\*Sexta-feira, 27\/11\* ⛅ 24°: adubar/);

    const two = buildWeekPlan({ today: TODAY, city: 'SP', plants: [costela, samambaia], reminders: [rem(1, 1, 'rega', TODAY, 7), rem(2, 2, 'rega', TODAY, 7)], forecast: null });
    const text = weekPlanLines(two);
    assert.match(text, /^\*Domingo, 22\/11\*\n• Costela: regar se a terra estiver seca \(até a água sair pelo furo do vaso\)\n• Samambaia: regar se a terra estiver seca \(devagar/);
    assert.match(weekPlanSummary(two), /^dom 22\/11: Costela regar se a terra estiver seca, Samambaia regar se a terra estiver seca$/);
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
