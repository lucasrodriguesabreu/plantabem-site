/**
 * Tabela de planos — PRECISA ficar igual a `api/src/plans.ts` (mude os dois
 * juntos). O financeiro nunca confia num valor em reais vindo do navegador:
 * sempre recalcula o preço a partir de `plan`/`cycle` aqui.
 */

export const PLANS = ['vaso', 'varanda', 'jardim'] as const;
export const CYCLES = ['mensal', 'anual'] as const;

export type PlanId = (typeof PLANS)[number];
export type Cycle = (typeof CYCLES)[number];

export interface Plan {
  id: PlanId;
  name: string;
  /** Preço por ciclo, em centavos. */
  prices: Record<Cycle, number>;
}

export const PLAN_TABLE: Record<PlanId, Plan> = {
  vaso: { id: 'vaso', name: 'Vaso', prices: { mensal: 1990, anual: 17910 } },
  varanda: { id: 'varanda', name: 'Varanda', prices: { mensal: 3490, anual: 31410 } },
  jardim: { id: 'jardim', name: 'Jardim', prices: { mensal: 5990, anual: 53910 } },
};

export const planPrice = (plan: PlanId, cycle: Cycle) => PLAN_TABLE[plan].prices[cycle];

export const cycleLabel: Record<Cycle, string> = { mensal: 'mensal', anual: 'anual' };

/** 1990 -> "19,90" */
export function reais(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}
