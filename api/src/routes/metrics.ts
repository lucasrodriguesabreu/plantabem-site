import { Hono } from 'hono';
import { all, get } from '../db.ts';
import { addDays, monthStartISO, todayISO } from '../lib/dates.ts';
import { costUsd } from '../lib/aiPricing.ts';
import { CYCLES, PLANS, PLAN_TABLE } from '../plans.ts';
import type { AppEnv, Deps } from '../types.ts';

/** Metas do teste de validação de 45 dias. */
const GOALS = { payingCustomers: 30, secondMonthRenewalRate: 0.6, aiCostMaxShareOfPlan: 0.2 };

const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

export function metricsRoutes({ db, config }: Deps) {
  const app = new Hono<AppEnv>();

  app.get('/', (c) => {
    const today = todayISO();
    const weekAgoDate = addDays(today, -7);
    const weekAgoTs = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const monthStart = monthStartISO();

    const counts = Object.fromEntries(
      all<{ status: string; n: number }>(db, 'SELECT status, COUNT(*) AS n FROM customers GROUP BY status').map((r) => [
        r.status,
        r.n,
      ]),
    ) as Record<string, number>;
    const activePaying = counts.ativo ?? 0;

    // Assinantes ativos por plano e por ciclo (zeros preenchidos).
    const activeBy = (col: 'plan' | 'cycle', keys: readonly string[]) => {
      const rows = all<{ k: string; n: number }>(
        db,
        `SELECT ${col} AS k, COUNT(*) AS n FROM customers WHERE status = 'ativo' GROUP BY ${col}`,
      );
      return Object.fromEntries(keys.map((k) => [k, rows.find((r) => r.k === k)?.n ?? 0]));
    };
    const byPlan = activeBy('plan', PLANS);
    const byCycle = activeBy('cycle', CYCLES);

    const newThisWeek = {
      signups: get<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM customers WHERE created_at >= ?', weekAgoTs)!.n,
      activations: get<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM customers WHERE start_date >= ?', weekAgoDate)!.n,
    };

    // Renovação do 2º mês (só assinantes mensais; o anual já pagou o ano):
    // entre quem já chegou à data da 1ª renovação (início há 30 dias ou mais),
    // quantos pagaram o 2º mês (months_paid >= 2).
    const renewal = get<{ eligible: number; renewed: number }>(
      db,
      `SELECT COUNT(*) AS eligible, COALESCE(SUM(months_paid >= 2), 0) AS renewed
         FROM customers WHERE cycle = 'mensal' AND start_date IS NOT NULL AND start_date <= ?`,
      addDays(today, -30),
    )!;

    // Minutos de atendimento no mês corrente.
    const perCustomer = all<{ customerId: number; name: string; status: string; minutes: number }>(
      db,
      `SELECT c.id AS customerId, c.name, c.status, SUM(i.minutes) AS minutes
         FROM interactions i JOIN customers c ON c.id = i.customer_id
        WHERE i.date >= ?
        GROUP BY c.id ORDER BY minutes DESC`,
      monthStart,
    );
    const totalMinutes = perCustomer.reduce((s, r) => s + r.minutes, 0);

    const cancellationReasons = all<{ reason: string; count: number }>(
      db,
      `SELECT MIN(TRIM(cancel_reason)) AS reason, COUNT(*) AS count
         FROM customers WHERE status = 'cancelado' AND cancel_reason IS NOT NULL
        GROUP BY LOWER(TRIM(cancel_reason)) ORDER BY count DESC, reason LIMIT 20`,
    ).map((r) => ({ ...r }));

    // Agrupa pelo tema (quando a equipe preenche) ou pelo texto da pergunta.
    const topQuestions = all<{ question: string; count: number }>(
      db,
      `SELECT MIN(TRIM(COALESCE(topic, question))) AS question, COUNT(*) AS count
         FROM interactions
        GROUP BY LOWER(TRIM(COALESCE(topic, question))) ORDER BY count DESC, question LIMIT 10`,
    ).map((r) => ({ ...r }));

    // Custo da IA no mês: soma dos tokens de ai_runs, por modelo, convertida em reais.
    const aiRows = all<{ model: string; runs: number; input: number; output: number; cacheRead: number; cacheWrite: number; contacts: number }>(
      db,
      `SELECT model, COUNT(*) AS runs, SUM(input_tokens) AS input, SUM(output_tokens) AS output,
              SUM(cache_read_tokens) AS cacheRead, SUM(cache_write_tokens) AS cacheWrite,
              COUNT(DISTINCT contact_id) AS contacts
         FROM ai_runs WHERE created_at >= ? GROUP BY model ORDER BY model`,
      monthStart,
    );
    const aiCostUsd = aiRows.reduce((s, r) => s + costUsd(r.model, r), 0);
    const aiCostBrl = aiCostUsd * config.usdBrl;
    const cheapestMonthly = PLAN_TABLE.vaso.prices.mensal / 100;

    // Funil do teste grátis no WhatsApp, etapa por etapa (desde o início).
    const n = (sql: string) => get<{ n: number }>(db, sql)!.n;
    const funnel = [
      { etapa: 'Conversas', n: n('SELECT COUNT(*) AS n FROM wa_contacts') },
      { etapa: 'Aceitaram a privacidade', n: n('SELECT COUNT(*) AS n FROM wa_contacts WHERE consent_at IS NOT NULL') },
      {
        etapa: 'Mandaram foto',
        n: n(`SELECT COUNT(DISTINCT contact_id) AS n FROM wa_messages WHERE direction = 'in' AND type = 'image'`),
      },
      { etapa: 'Receberam o diagnóstico grátis', n: n('SELECT COUNT(*) AS n FROM wa_contacts WHERE free_diagnosis_at IS NOT NULL') },
      { etapa: 'Receberam a oferta (3 dias + link)', n: n('SELECT COUNT(*) AS n FROM wa_contacts WHERE offer_sent_at IS NOT NULL') },
      {
        etapa: 'Receberam o lembrete',
        n: n(`SELECT COUNT(*) AS n FROM wa_contacts WHERE followup_sent_at IS NOT NULL AND followup_sent_at != 'pulado'`),
      },
      {
        etapa: 'Pagaram',
        n: n(`SELECT COUNT(*) AS n FROM wa_contacts w JOIN customers cu ON cu.id = w.customer_id WHERE cu.start_date IS NOT NULL`),
      },
    ];

    return c.json({
      generatedAt: new Date().toISOString(),
      funnel,
      goals: GOALS,
      customers: {
        activePaying,
        awaitingPayment: counts.aguardando_pagamento ?? 0,
        cancelled: counts.cancelado ?? 0,
        byPlan,
        byCycle,
      },
      newThisWeek,
      secondMonthRenewal: {
        eligible: renewal.eligible,
        renewed: renewal.renewed,
        rate: renewal.eligible ? round(renewal.renewed / renewal.eligible, 3) : null,
      },
      minutesThisMonth: {
        month: monthStart.slice(0, 7),
        totalMinutes,
        limitPerCustomer: config.minutesLimit,
        avgPerActiveCustomer: activePaying ? round(totalMinutes / activePaying) : null,
        avgPerCustomerServed: perCustomer.length ? round(totalMinutes / perCustomer.length) : null,
        customersOverLimit: perCustomer.filter((r) => r.minutes > config.minutesLimit).map((r) => ({ ...r })),
      },
      aiCostThisMonth: {
        month: monthStart.slice(0, 7),
        requests: aiRows.reduce((s, r) => s + r.runs, 0),
        costUsd: round(aiCostUsd, 2),
        costBrl: round(aiCostBrl, 2),
        usdBrl: config.usdBrl,
        /** Custo médio da IA por assinante ativo (inclui o custo dos testes grátis). */
        avgPerActiveCustomerBrl: activePaying ? round(aiCostBrl / activePaying, 2) : null,
        /** Meta: até 20% do plano mais barato (Vaso mensal). */
        targetMaxPerCustomerBrl: round(cheapestMonthly * GOALS.aiCostMaxShareOfPlan, 2),
        byModel: aiRows.map((r) => ({ ...r, costUsd: round(costUsd(r.model, r), 4) })),
      },
      cancellationReasons,
      topQuestions,
    });
  });

  return app;
}
