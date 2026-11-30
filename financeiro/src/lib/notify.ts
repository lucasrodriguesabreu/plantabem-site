import type { Config } from '../config.ts';
import type { DB } from '../db.ts';
import { claimNotify, getByMpId, recordConfirmation, releaseNotify } from './paymentsStore.ts';
import { setSubscriptionExpiry } from './subscriptionsStore.ts';

/**
 * Quando um pagamento vira `approved` (webhook, ou resposta imediata do
 * cartão), avisa a API principal (`POST /api/internal/payments/confirm`) para
 * ela ativar/renovar o cliente. `claimNotify` garante que isto só acontece uma
 * vez por pagamento, mesmo com webhooks duplicados do Mercado Pago.
 *
 * A resposta da API traz até quando o plano passou a valer (`renewalDate`) e o
 * WhatsApp do cliente; os dois ficam gravados na linha do pagamento.
 */
export async function notifyIfApproved(db: DB, config: Config, mpPaymentId: string): Promise<void> {
  const row = await getByMpId(db, mpPaymentId);
  if (!row || row.status !== 'approved') return;
  if (!(await claimNotify(db, mpPaymentId))) return; // já aprovado antes, ou já avisado

  if (!config.apiUrl || !config.internalApiKey) {
    console.error(`[pagamento] ${mpPaymentId} aprovado mas API_URL/INTERNAL_API_KEY não configurados — cliente #${row.customerId} não foi ativado.`);
    await releaseNotify(db, mpPaymentId);
    return;
  }

  try {
    const res = await fetch(`${config.apiUrl}/api/internal/payments/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-internal-key': config.internalApiKey },
      body: JSON.stringify({ customerId: row.customerId, mpPaymentId }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`API principal respondeu ${res.status}`);
    console.info(`[pagamento] cliente #${row.customerId} confirmado na API principal (pagamento ${mpPaymentId})`);

    // Os dados extras são um complemento: se vierem faltando (API antiga) ou der erro ao gravar,
    // o cliente já foi ativado e o pagamento não deve ser reenviado.
    try {
      const body = (await res.json()) as { renewalDate?: unknown; whatsapp?: unknown };
      const planExpiresAt = typeof body.renewalDate === 'string' ? body.renewalDate : null;
      const whatsapp = typeof body.whatsapp === 'string' ? body.whatsapp.replace(/\D/g, '').slice(0, 20) || null : null;
      await recordConfirmation(db, mpPaymentId, { planExpiresAt, whatsapp });
      if (row.subscriptionId) await setSubscriptionExpiry(db, row.subscriptionId, planExpiresAt);
    } catch (err) {
      console.error(`[pagamento] pagamento ${mpPaymentId}: não foi possível gravar vencimento/WhatsApp:`, err);
    }
  } catch (err) {
    console.error(`[pagamento] falha ao confirmar cliente #${row.customerId} na API principal:`, err);
    await releaseNotify(db, mpPaymentId); // tenta de novo num próximo webhook ou sincronização
  }
}
