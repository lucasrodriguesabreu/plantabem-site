import crypto from 'node:crypto';
import { CYCLES, PLANS, type Cycle, type PlanId } from '../plans.ts';

/**
 * Confere o "ticket" assinado pela API principal (`api/src/services/payment.ts`,
 * `signCheckoutTicket`) — mesmo segredo (`CHECKOUT_LINK_SECRET`) dos dois lados.
 * Nunca confiamos no valor em reais: só em `plan`/`cycle` (reais são recalculados
 * na nossa própria tabela, `src/plans.ts`).
 */
export interface CheckoutTicket {
  customerId: number;
  plan: PlanId;
  cycle: Cycle;
  name: string;
  email: string | null;
  /** WhatsApp do cliente (só dígitos); null em tickets de uma versão antiga da API. */
  whatsapp: string | null;
  exp: number;
}

function isPlanId(v: unknown): v is PlanId {
  return typeof v === 'string' && (PLANS as readonly string[]).includes(v);
}
function isCycle(v: unknown): v is Cycle {
  return typeof v === 'string' && (CYCLES as readonly string[]).includes(v);
}

export function readCheckoutTicket(secret: string, ticket: string, now = Date.now()): CheckoutTicket | null {
  if (!secret || !ticket) return null;
  const [data, mac] = ticket.split('.');
  if (!data || !mac) return null;
  const expected = crypto.createHmac('sha256', secret).update(data).digest();
  let given: Buffer;
  try {
    given = Buffer.from(mac, 'base64url');
  } catch {
    return null;
  }
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const body = JSON.parse(Buffer.from(data, 'base64url').toString()) as Record<string, unknown>;
    if (
      typeof body.exp !== 'number' ||
      body.exp <= now ||
      typeof body.customerId !== 'number' ||
      !Number.isInteger(body.customerId) ||
      body.customerId <= 0 ||
      !isPlanId(body.plan) ||
      !isCycle(body.cycle) ||
      typeof body.name !== 'string'
    ) {
      return null;
    }
    const email = typeof body.email === 'string' ? body.email : null;
    const whatsapp = typeof body.whatsapp === 'string' && /^\d{10,13}$/.test(body.whatsapp) ? body.whatsapp : null;
    return { customerId: body.customerId, plan: body.plan, cycle: body.cycle, name: body.name, email, whatsapp, exp: body.exp };
  } catch {
    return null;
  }
}
