/**
 * Tabela de planos da v2 — fonte única para validação, cobrança, métricas e
 * para o site (via GET /api/plans). Valores em centavos de real.
 * Acima de 40 plantas (empresas) o plano é sob consulta e não passa pelo cadastro.
 */

export const PLANS = ['vaso', 'varanda', 'jardim'] as const;
export const CYCLES = ['mensal', 'anual'] as const;

export type PlanId = (typeof PLANS)[number];
export type Cycle = (typeof CYCLES)[number];

export interface Plan {
  id: PlanId;
  name: string;
  maxPlants: number;
  /** Preço por ciclo, em centavos. */
  prices: Record<Cycle, number>;
}

export const PLAN_TABLE: Record<PlanId, Plan> = {
  vaso: { id: 'vaso', name: 'Vaso', maxPlants: 5, prices: { mensal: 1990, anual: 17910 } },
  varanda: { id: 'varanda', name: 'Varanda', maxPlants: 15, prices: { mensal: 3490, anual: 31410 } },
  jardim: { id: 'jardim', name: 'Jardim', maxPlants: 40, prices: { mensal: 5990, anual: 53910 } },
};

/** Planos em ordem crescente de plantas. */
export const PLAN_LIST: Plan[] = PLANS.map((id) => PLAN_TABLE[id]);

/** Teto absoluto de plantas por cliente (maior plano). */
export const MAX_PLANTS = Math.max(...PLAN_LIST.map((pl) => pl.maxPlants));

/** Duração de cada ciclo, em dias (para a data de renovação). */
export const CYCLE_DAYS: Record<Cycle, number> = { mensal: 30, anual: 365 };
/** Meses cobertos por um pagamento de cada ciclo. */
export const CYCLE_MONTHS: Record<Cycle, number> = { mensal: 1, anual: 12 };

export const planPrice = (plan: PlanId, cycle: Cycle) => PLAN_TABLE[plan].prices[cycle];

/** Menor plano que comporta `plants` plantas, ou `null` se for sob consulta. */
export const smallestPlanFor = (plants: number): Plan | null => PLAN_LIST.find((pl) => plants <= pl.maxPlants) ?? null;
