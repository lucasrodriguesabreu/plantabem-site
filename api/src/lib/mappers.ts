/** Colunas SQL com aliases em camelCase, reaproveitadas pelas rotas. */

export const CUSTOMER_COLS = `
  c.id, c.name, c.whatsapp, c.email, c.city, c.status,
  c.plan, c.cycle, c.notice_day AS noticeDay, c.source,
  (c.google_sub IS NOT NULL) AS googleLinked, c.email_verified_at AS emailVerifiedAt,
  c.start_date AS startDate, c.renewal_date AS renewalDate, c.months_paid AS monthsPaid,
  c.cancel_reason AS cancelReason, c.cancelled_at AS cancelledAt,
  c.lgpd_consent AS lgpdConsent, c.lgpd_consent_at AS lgpdConsentAt,
  c.created_at AS createdAt, c.updated_at AS updatedAt`;

export const PLANT_COLS = `
  pl.id, pl.customer_id AS customerId, pl.nickname, pl.species, pl.light,
  pl.pot_type AS potType, pl.environment, pl.toxicity, pl.notes, pl.health, pl.location,
  pl.created_at AS createdAt, pl.updated_at AS updatedAt`;

export const REMINDER_COLS = `
  r.id, r.plant_id AS plantId, r.type, r.next_date AS nextDate,
  r.frequency_days AS frequencyDays, r.done_at AS doneAt, r.created_at AS createdAt`;

export const INTERACTION_COLS = `
  i.id, i.customer_id AS customerId, i.date, i.minutes, i.question, i.topic,
  i.answer_summary AS answerSummary, i.staff_user_id AS staffUserId,
  i.staff_name AS staffName, i.created_at AS createdAt`;

/** node:sqlite devolve objetos sem protótipo e 0/1 para booleanos; normaliza para JSON. */
export function customerOut<T extends { lgpdConsent?: unknown; googleLinked?: unknown }>(row: T) {
  return { ...row, lgpdConsent: row.lgpdConsent === 1, googleLinked: row.googleLinked === 1 };
}

export const plain = <T extends object>(row: T): T => ({ ...row });
