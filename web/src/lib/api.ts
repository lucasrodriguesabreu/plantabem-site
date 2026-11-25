// Cliente da API. Em dev o Vite faz proxy de /api para localhost:8787;
// em produção a API fica no mesmo domínio (ou defina VITE_API_URL).
const BASE = import.meta.env.VITE_API_URL ?? '';

export class ApiError extends Error {
  status: number;
  code: string;
  details: { field?: string; message: string }[];
  constructor(status: number, code: string, message: string, details: { field?: string; message: string }[] = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(`${BASE}/api${path}`, {
      credentials: 'include',
      ...rest,
      headers: { ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...rest.headers },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
  } catch {
    throw new ApiError(0, 'sem_conexao', 'Não conseguimos falar com o servidor. Confira sua internet e tente de novo.');
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const e = body?.error;
    throw new ApiError(res.status, e?.code ?? 'erro', e?.message ?? 'Algo deu errado. Tente de novo em instantes.', e?.details ?? []);
  }
  return body as T;
}

// ---------- tipos ----------
export type Status = 'aguardando_pagamento' | 'ativo' | 'cancelado';
export type Light = 'sol_direto' | 'meia_sombra' | 'sombra';
export type Environment = 'dentro' | 'fora';
export type Toxicity = 'segura' | 'incerta' | 'toxica';
export type PetSpecies = 'gato' | 'cachorro' | 'outro';
export type ReminderType = 'rega' | 'adubacao' | 'revisao';

export interface Config {
  paymentLink: string;
  whatsappNumber: string;
  /** Formulário de cadastro do site ligado (senão, com WhatsApp, /cadastro leva ao WhatsApp). */
  signupForm?: boolean;
  /** Client id do Google; vazio = sem botão "Continuar com o Google". */
  googleClientId?: string;
}
export interface Customer {
  id: number;
  name: string;
  whatsapp: string;
  email: string | null;
  city: string;
  status: Status;
  startDate: string | null;
  renewalDate: string | null;
  monthsPaid: number;
  cancelReason: string | null;
  createdAt: string;
  lgpdConsentAt: string | null;
  source?: 'site' | 'whatsapp';
  googleLinked?: boolean;
  plan?: 'vaso' | 'varanda' | 'jardim';
}
export interface CustomerRow extends Customer {
  plantCount: number;
  petCount: number;
  minutesThisMonth: number;
}
export interface Pet {
  id: number;
  species: PetSpecies;
  name: string;
}
export interface Reminder {
  id: number;
  plantId: number;
  type: ReminderType;
  nextDate: string;
  frequencyDays: number | null;
  doneAt: string | null;
}
export type Health = 'bem' | 'atencao' | 'analise';
export interface PlantRecord {
  id: number;
  plantId: number;
  kind: 'cadastro' | 'foto' | 'diagnostico' | 'feito' | 'orientacao';
  title: string;
  text: string | null;
  health: Health | null;
  photoUrl: string | null;
  source: 'ia' | 'equipe' | 'cliente';
  createdAt: string;
}
export interface PlantPhoto {
  id: number;
  url: string;
  createdAt: string;
}
export interface Plant {
  id: number;
  customerId: number;
  nickname: string;
  species: string | null;
  light: Light;
  potType: string;
  environment: Environment;
  toxicity: Toxicity;
  notes: string | null;
  health: Health | null;
  location: string | null;
  reminders: Reminder[];
  records: PlantRecord[];
  photos: PlantPhoto[];
}
export interface Interaction {
  id: number;
  date: string;
  minutes: number;
  question: string;
  topic: string | null;
  answerSummary: string | null;
  staffName: string | null;
}
export interface CustomerDetail {
  customer: Customer;
  pets: Pet[];
  plants: Plant[];
  interactions: Interaction[];
  minutesThisMonth: number;
  contacts: { id: number; phone: string; stage: string; needsHuman: boolean; handoffReason: string | null }[];
}

// ---------- WhatsApp ----------
export interface WaContact {
  id: number;
  phone: string;
  profileName: string | null;
  customerId: number | null;
  customerName?: string | null;
  stage: 'novo' | 'teste' | 'cadastro' | 'cliente';
  consentAt: string | null;
  lastInboundAt: string | null;
  needsHuman: boolean;
  handoffReason: string | null;
  windowOpen: boolean;
  lastMessage?: string | null;
}
export interface WaMessage {
  id: number;
  direction: 'in' | 'out';
  author: 'cliente' | 'ia' | 'equipe';
  type: 'text' | 'image' | 'interactive' | 'template' | 'outro';
  body: string | null;
  status: 'recebida' | 'enviada' | 'entregue' | 'lida' | 'falhou';
  mediaUrl: string | null;
  staffName: string | null;
  createdAt: string;
}
/** Diagnóstico da IA guardado (o grátis fica sem planta até o cliente cadastrar uma). */
export interface WaDiagnosis {
  id: number;
  plantId: number | null;
  plantNickname: string | null;
  health: Health;
  toxicity: 'toxica' | 'segura' | 'incerta';
  title: string;
  guidance: string | null;
  photoUrls: string[];
  createdAt: string;
}
export const STAGE_LABEL: Record<WaContact['stage'], string> = {
  novo: 'Novo',
  teste: 'Fez o teste grátis',
  cadastro: 'Cadastrado',
  cliente: 'Cliente',
};
export const HEALTH_LABEL: Record<Health, string> = { bem: 'Bem', atencao: 'Atenção', analise: 'Em análise' };
/** URL de foto servida pela API (rotas da equipe). */
export const mediaSrc = (url: string) => `${BASE}${url}`;
export interface WeekReminder extends Reminder {
  overdue: boolean;
  plantNickname: string;
  customerId: number;
  customerName: string;
}
export interface Metrics {
  /** Funil do teste grátis no WhatsApp, da primeira conversa ao pagamento. */
  funnel: { etapa: string; n: number }[];
  goals: { payingCustomers: number; secondMonthRenewalRate: number };
  customers: { activePaying: number; awaitingPayment: number; cancelled: number };
  newThisWeek: { signups: number; activations: number };
  secondMonthRenewal: { eligible: number; renewed: number; rate: number | null };
  minutesThisMonth: {
    month: string;
    totalMinutes: number;
    limitPerCustomer: number;
    avgPerActiveCustomer: number | null;
    avgPerCustomerServed: number | null;
    customersOverLimit: { customerId: number; name: string; status: Status; minutes: number }[];
  };
  aiCostThisMonth: {
    month: string;
    requests: number;
    costUsd: number;
    costBrl: number;
    avgPerActiveCustomerBrl: number | null;
    targetMaxPerCustomerBrl: number;
  };
  cancellationReasons: { reason: string; count: number }[];
  topQuestions: { question: string; count: number }[];
}
export interface StaffUser {
  id: number;
  email: string;
  name: string;
}

export const STATUS_LABEL: Record<Status, string> = {
  aguardando_pagamento: 'Aguardando pagamento',
  ativo: 'Ativo',
  cancelado: 'Cancelado',
};
export const REMINDER_LABEL: Record<ReminderType, string> = { rega: 'Rega', adubacao: 'Adubação', revisao: 'Revisão' };
export const PET_LABEL: Record<PetSpecies, string> = { gato: 'Gato', cachorro: 'Cachorro', outro: 'Outro' };
export const ENV_LABEL: Record<Environment, string> = { dentro: 'Dentro de casa', fora: 'Fora de casa' };

export function formatWhatsapp(d: string) {
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return d;
}
export function formatDate(iso: string | null) {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}
