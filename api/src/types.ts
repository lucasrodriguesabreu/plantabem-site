import type { Config } from './config.ts';
import type { DB } from './db.ts';
import type { Services } from './services/index.ts';

export interface StaffUser {
  id: number;
  email: string;
  name: string;
}

export interface Deps {
  db: DB;
  config: Config;
  services: Services;
}

/** Cliente logado na área do cliente (`/minha-area`). */
export interface CustomerUser {
  id: number;
  name: string;
}

export type AppEnv = {
  Variables: {
    staff: StaffUser;
    customer: CustomerUser;
  };
};

export const CUSTOMER_STATUS = ['aguardando_pagamento', 'ativo', 'cancelado'] as const;
export const PET_SPECIES = ['gato', 'cachorro', 'outro'] as const;
export const LIGHT = ['sol_direto', 'meia_sombra', 'sombra'] as const;
export const ENVIRONMENT = ['dentro', 'fora'] as const;
export const TOXICITY = ['toxica', 'segura', 'incerta'] as const;
export const REMINDER_TYPES = ['rega', 'adubacao', 'revisao'] as const;
export { CYCLES, MAX_PLANTS, PLANS, type Cycle, type PlanId } from './plans.ts';
/** Dia da semana do aviso semanal escolhido pelo cliente. */
export const WEEKDAYS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'] as const;
export type Weekday = (typeof WEEKDAYS)[number];
