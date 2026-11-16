// Planos da v2 (hipóteses do plano de validação). Mesma tabela de api/src/plans.ts:
// valores em centavos. Mude os dois juntos.
export type PlanId = 'vaso' | 'varanda' | 'jardim';
export type Cycle = 'mensal' | 'anual';

export interface Plan {
  id: PlanId;
  name: string;
  maxPlants: number;
  monthly: number;
  annual: number;
}

export const PLANS: Plan[] = [
  { id: 'vaso', name: 'Vaso', maxPlants: 5, monthly: 1990, annual: 17910 },
  { id: 'varanda', name: 'Varanda', maxPlants: 15, monthly: 3490, annual: 31410 },
  { id: 'jardim', name: 'Jardim', maxPlants: 40, monthly: 5990, annual: 53910 },
];

export const planById = (id: PlanId) => PLANS.find((p) => p.id === id)!;

/** 1990 -> "19,90" */
export function reais(cents: number) {
  return (cents / 100).toFixed(2).replace('.', ',');
}

/** Valor anual dividido por 12, arredondado ao centavo como no plano: 17910 -> "14,93". */
export function perMonth(annualCents: number) {
  return reais(Math.round(annualCents / 12));
}

export const WEEKDAYS = [
  { id: 'seg', label: 'Segunda' },
  { id: 'ter', label: 'Terça' },
  { id: 'qua', label: 'Quarta' },
  { id: 'qui', label: 'Quinta' },
  { id: 'sex', label: 'Sexta' },
  { id: 'sab', label: 'Sábado' },
  { id: 'dom', label: 'Domingo' },
] as const;
export type Weekday = (typeof WEEKDAYS)[number]['id'];
