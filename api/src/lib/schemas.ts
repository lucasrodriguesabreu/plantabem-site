import { z } from 'zod';
import { PLAN_TABLE, smallestPlanFor } from '../plans.ts';
import { CYCLES, ENVIRONMENT, LIGHT, MAX_PLANTS, PET_SPECIES, PLANS, REMINDER_TYPES, TOXICITY, WEEKDAYS } from '../types.ts';
import { isValidDateISO } from './dates.ts';

const text = (max: number, label: string) =>
  z.string({ error: `${label}: campo obrigatório.` }).trim().min(1, `${label}: campo obrigatório.`).max(max, `${label}: máximo de ${max} caracteres.`);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo de ${max} caracteres.`)
    .nullish()
    .transform((v) => (v ? v : null));

export const dateISO = z
  .string()
  .refine(isValidDateISO, 'Data inválida. Use o formato AAAA-MM-DD.');

/**
 * WhatsApp brasileiro: aceita com ou sem máscara/+55 e guarda só os dígitos
 * com DDD (10 ou 11 dígitos).
 */
export const whatsapp = z
  .string({ error: 'WhatsApp: campo obrigatório.' })
  .transform((v) => {
    let d = v.replace(/\D/g, '');
    if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2);
    return d;
  })
  .refine((d) => /^[1-9][1-9]\d{8,9}$/.test(d), 'WhatsApp inválido. Informe DDD + número, ex.: (11) 91234-5678.');

export const petInput = z.object({
  species: z.enum(PET_SPECIES, { error: 'Espécie do pet inválida (gato, cachorro ou outro).' }),
  name: text(60, 'Nome do pet'),
});

export const plantInput = z.object({
  nickname: text(60, 'Apelido da planta'),
  light: z.enum(LIGHT, { error: 'Luz inválida (sol_direto, meia_sombra ou sombra).' }),
  potType: text(60, 'Tipo de vaso'),
  environment: z.enum(ENVIRONMENT, { error: 'Ambiente inválido (dentro ou fora).' }),
  notes: optionalText(1000),
});

export const signupInput = z
  .object({
    name: text(120, 'Nome'),
    whatsapp,
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(200)
      .nullish()
      .transform((v) => (v ? v : null))
      .refine((v) => v === null || z.email().safeParse(v).success, 'E-mail inválido.'),
    city: text(120, 'Cidade'),
    lgpdConsent: z.literal(true, {
      error: 'É preciso aceitar a política de privacidade (LGPD) para continuar.',
    }),
    pets: z.array(petInput).max(10, 'Máximo de 10 pets.').default([]),
    plants: z
      .array(plantInput, { error: 'Informe as plantas.' })
      .min(1, 'Cadastre pelo menos 1 planta.')
      .max(MAX_PLANTS, `Acima de ${MAX_PLANTS} plantas o plano é sob consulta. Fale com a gente.`),
    plan: z.enum(PLANS, { error: 'Plano inválido (vaso, varanda ou jardim).' }),
    cycle: z.enum(CYCLES, { error: 'Ciclo inválido (mensal ou anual).' }),
    noticeDay: z.enum(WEEKDAYS, { error: 'Dia do aviso inválido (seg, ter, qua, qui, sex, sab ou dom).' }),
    /** Comprovante de `POST /api/signup/google`: o e-mail passa a ser o da conta Google, já confirmado. */
    googleTicket: z.string().max(2000).nullish(),
  })
  .superRefine((v, ctx) => {
    const plan = PLAN_TABLE[v.plan];
    const n = v.plants.length;
    if (n <= plan.maxPlants) return;
    const next = smallestPlanFor(n);
    ctx.addIssue({
      code: 'custom',
      path: ['plants'],
      message: next
        ? `O plano ${plan.name} cobre até ${plan.maxPlants} plantas. Para ${n} plantas, escolha o plano ${next.name} (até ${next.maxPlants}).`
        : `Acima de ${MAX_PLANTS} plantas o plano é sob consulta. Fale com a gente.`,
    });
  });

export const plantCreateInput = plantInput.extend({
  species: optionalText(120),
  toxicity: z.enum(TOXICITY).optional(),
});

export const plantUpdateInput = z
  .object({
    nickname: text(60, 'Apelido da planta'),
    species: optionalText(120),
    light: z.enum(LIGHT),
    potType: text(60, 'Tipo de vaso'),
    environment: z.enum(ENVIRONMENT),
    toxicity: z.enum(TOXICITY),
    notes: optionalText(1000),
  })
  .partial()
  .refine((o) => Object.keys(o).length > 0, 'Nenhum campo para atualizar.');

export const reminderCreateInput = z.object({
  plantId: z.number().int().positive(),
  type: z.enum(REMINDER_TYPES, { error: 'Tipo inválido (rega, adubacao ou revisao).' }),
  nextDate: dateISO,
  frequencyDays: z.number().int().min(1).max(365).nullish(),
});

export const reminderUpdateInput = z
  .object({
    type: z.enum(REMINDER_TYPES),
    nextDate: dateISO,
    frequencyDays: z.number().int().min(1).max(365).nullable(),
    doneAt: dateISO.nullable(),
  })
  .partial()
  .refine((o) => Object.keys(o).length > 0, 'Nenhum campo para atualizar.');

export const interactionInput = z.object({
  date: dateISO.optional(),
  minutes: z.number({ error: 'Minutos: informe um número.' }).int('Minutos: use número inteiro.').min(0).max(600),
  question: text(2000, 'Pergunta'),
  topic: optionalText(80),
  answerSummary: optionalText(4000),
});
