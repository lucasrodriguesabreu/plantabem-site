import type { Config } from '../config.ts';
import type { DB } from '../db.ts';
import { claimNotify, getByMpId, releaseNotify } from './paymentsStore.ts';

/**
 * Quando um pagamento vira `approved` (webhook, ou resposta imediata do
 * cartão), avisa a API principal (`POST /api/internal/payments/confirm`) para
 * ela ativar/renovar o cliente. `claimNotify` garante que isto só acontece uma
 * vez por pagamento, mesmo com webhooks duplicados do Mercado Pago.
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
  } catch (err) {
    console.error(`[pagamento] falha ao confirmar cliente #${row.customerId} na API principal:`, err);
    await releaseNotify(db, mpPaymentId); // tenta de novo num próximo webhook ou sincronização
  }
}
