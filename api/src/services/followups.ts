import { all, run } from '../db.ts';
import { nowISO } from '../lib/dates.ts';
import { offerText, sendAndRecord, type ConversationDeps } from './conversation.ts';

/**
 * Lembrete do teste grátis: cerca de 20 h depois da oferta, ainda dentro da janela de 24 h da
 * Meta (texto livre, sem custo de modelo), pergunta como a planta está e repete o link.
 * Uma vez por contato. Chamado de hora em hora junto com o aviso semanal.
 */

export const FOLLOWUP_AFTER_MS = 20 * 60 * 60 * 1000;
/** Margem antes de a janela de 24 h fechar: depois disso, não manda. */
const WINDOW_MS = 24 * 60 * 60 * 1000 - 30 * 60 * 1000;

type Row = { contactId: number; customerId: number; name: string; offerAt: string; lastInboundAt: string | null; plant: string | null };

export async function runFollowUps(deps: ConversationDeps, now: Date = new Date()): Promise<{ sent: number; skipped: number }> {
  const { db } = deps;
  const result = { sent: 0, skipped: 0 };
  const due = all<Row>(
    db,
    `SELECT w.id AS contactId, cu.id AS customerId, cu.name, w.offer_sent_at AS offerAt, w.last_inbound_at AS lastInboundAt,
            (SELECT nickname FROM plants WHERE customer_id = cu.id ORDER BY id LIMIT 1) AS plant
       FROM wa_contacts w JOIN customers cu ON cu.id = w.customer_id
      WHERE w.offer_sent_at IS NOT NULL AND w.followup_sent_at IS NULL
        AND w.needs_human = 0 AND w.paused_notices = 0 AND cu.status = 'aguardando_pagamento'
      ORDER BY w.id`,
  );
  for (const r of due) {
    if (now.getTime() - Date.parse(r.offerAt) < FOLLOWUP_AFTER_MS) continue;
    const windowOpen = r.lastInboundAt !== null && now.getTime() - Date.parse(r.lastInboundAt) < WINDOW_MS;
    if (!windowOpen) {
      // Janela fechada: não insiste (só modelo pago chegaria). Marca para não tentar de novo.
      run(db, `UPDATE wa_contacts SET followup_sent_at = 'pulado' WHERE id = ?`, r.contactId);
      result.skipped++;
      continue;
    }
    const first = r.name.trim().split(/\s+/)[0] || 'tudo bem';
    const plant = r.plant ? `a ${r.plant}` : 'sua planta';
    const text =
      `Oi, ${first}! Como está ${plant} hoje? 🌿 Antes de regar, toque a terra com o dedo: se ainda estiver úmida, espere mais um dia.\n\n` +
      (await offerText(deps, r.customerId));
    const sent = await sendAndRecord(deps, r.contactId, { text }, 'ia');
    if (sent.ok) {
      run(db, 'UPDATE wa_contacts SET followup_sent_at = ? WHERE id = ?', nowISO(), r.contactId);
      result.sent++;
    }
  }
  if (result.sent) console.info(`[lembrete] enviados ${result.sent}, pulados ${result.skipped}`);
  return result;
}
