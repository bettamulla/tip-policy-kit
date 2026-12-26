import { generateId } from "./uuid";

export interface UserRecord {
  id: string;
  email: string;
  password_hash: string;
  role: string;
  created_at: string;
  updated_at: string;
}

export type PublicUser = Omit<UserRecord, "password_hash">;

export interface SessionRecord {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  created_at: string;
}

export interface ResetTokenRecord {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  consumed_at: string | null;
  created_at: string;
}

export interface BusinessRecord {
  id: string;
  user_id: string;
  name: string;
  business_type: string;
  workplace_location: string;
  jurisdiction: string;
  worker_count: number;
  tipping_arrangements: string | null;
  existing_policy_status: string | null;
  consultation_required: number | null;
  created_at: string;
  updated_at: string;
}

export interface BusinessInput {
  name: string;
  business_type: string;
  workplace_location: string;
  jurisdiction: string;
  worker_count: number;
  tipping_arrangements: string | null;
  existing_policy_status: string | null;
  consultation_required: number | null;
}

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    created_at: user.created_at,
    updated_at: user.updated_at,
  };
}

export function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /UNIQUE constraint failed|PRIMARY KEY constraint failed/i.test(error.message)
  );
}

export async function getUserByEmail(
  db: D1Database,
  email: string,
): Promise<UserRecord | null> {
  return (
    (await db
      .prepare("SELECT * FROM users WHERE email = ?")
      .bind(email)
      .first<UserRecord>()) ?? null
  );
}

export async function getUserById(
  db: D1Database,
  id: string,
): Promise<UserRecord | null> {
  return (
    (await db
      .prepare("SELECT * FROM users WHERE id = ?")
      .bind(id)
      .first<UserRecord>()) ?? null
  );
}

export async function createUser(
  db: D1Database,
  email: string,
  passwordHash: string,
  now: string,
): Promise<UserRecord> {
  const user: UserRecord = {
    id: generateId(),
    email,
    password_hash: passwordHash,
    role: "business_owner",
    created_at: now,
    updated_at: now,
  };
  await db
    .prepare(
      "INSERT INTO users (id, email, password_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(user.id, user.email, user.password_hash, user.role, user.created_at, user.updated_at)
    .run();
  return user;
}

export async function createSession(
  db: D1Database,
  userId: string,
  tokenHash: string,
  expiresAt: string,
  now: string,
): Promise<SessionRecord> {
  const session: SessionRecord = {
    id: generateId(),
    user_id: userId,
    token_hash: tokenHash,
    expires_at: expiresAt,
    created_at: now,
  };
  await db
    .prepare(
      "INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(session.id, session.user_id, session.token_hash, session.expires_at, session.created_at)
    .run();
  return session;
}

export async function getSessionByTokenHash(
  db: D1Database,
  tokenHash: string,
): Promise<SessionRecord | null> {
  return (
    (await db
      .prepare("SELECT * FROM sessions WHERE token_hash = ?")
      .bind(tokenHash)
      .first<SessionRecord>()) ?? null
  );
}

export async function deleteSession(db: D1Database, id: string): Promise<void> {
  await db.prepare("DELETE FROM sessions WHERE id = ?").bind(id).run();
}

export async function deleteSessionsByUser(db: D1Database, userId: string): Promise<void> {
  await db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId).run();
}

export async function createResetToken(
  db: D1Database,
  userId: string,
  tokenHash: string,
  expiresAt: string,
  now: string,
): Promise<ResetTokenRecord> {
  const record: ResetTokenRecord = {
    id: generateId(),
    user_id: userId,
    token_hash: tokenHash,
    expires_at: expiresAt,
    consumed_at: null,
    created_at: now,
  };
  await db
    .prepare(
      "INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, consumed_at, created_at) VALUES (?, ?, ?, ?, NULL, ?)",
    )
    .bind(record.id, record.user_id, record.token_hash, record.expires_at, record.created_at)
    .run();
  return record;
}

/**
 * Atomically marks an unconsumed, unexpired reset token as consumed.
 * Returns the associated user ID, or null if the token is invalid/expired/used.
 */
export async function consumeResetToken(
  db: D1Database,
  tokenHash: string,
  now: string,
): Promise<string | null> {
  const { results } = await db
    .prepare(
      "UPDATE password_reset_tokens SET consumed_at = ? WHERE token_hash = ? AND consumed_at IS NULL AND expires_at > ? RETURNING user_id",
    )
    .bind(now, tokenHash, now)
    .all<{ user_id: string }>();
  return results[0]?.user_id ?? null;
}

export async function updatePassword(
  db: D1Database,
  userId: string,
  passwordHash: string,
  now: string,
): Promise<void> {
  await db
    .prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?")
    .bind(passwordHash, now, userId)
    .run();
}

export interface ConsultationRecord {
  id: string;
  business_id: string;
  consultation_type: string;
  title: string;
  description: string | null;
  opens_at: string;
  closes_at: string;
  status: string;
  representative_involved: number;
  representative_name: string | null;
  representative_role: string | null;
  representative_involved_at: string | null;
  eligible_worker_count: number | null;
  outcomes_published_at: string | null;
  invite_method: string | null;
  notified_at: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConsultationInput {
  consultation_type: string;
  title: string;
  description: string | null;
  opens_at: string;
  closes_at: string;
  representative_involved: number;
  representative_name: string | null;
  representative_role: string | null;
  representative_involved_at: string | null;
  invite_method: string | null;
  notified_at: string | null;
}

export async function createConsultation(
  db: D1Database,
  businessId: string,
  input: ConsultationInput,
  now: string,
  eligibleWorkerCount: number | null,
): Promise<ConsultationRecord> {
  const consultation: ConsultationRecord = {
    id: generateId(),
    business_id: businessId,
    ...input,
    eligible_worker_count: eligibleWorkerCount,
    outcomes_published_at: null,
    closed_at: null,
    status: "open",
    created_at: now,
    updated_at: now,
  };
  await db
    .prepare(
      "INSERT INTO consultations (id, business_id, consultation_type, title, description, opens_at, closes_at, status, representative_involved, representative_name, representative_role, representative_involved_at, eligible_worker_count, outcomes_published_at, invite_method, notified_at, closed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(
      consultation.id,
      consultation.business_id,
      consultation.consultation_type,
      consultation.title,
      consultation.description,
      consultation.opens_at,
      consultation.closes_at,
      consultation.status,
      consultation.representative_involved,
      consultation.representative_name,
      consultation.representative_role,
      consultation.representative_involved_at,
      consultation.eligible_worker_count,
      consultation.outcomes_published_at,
      consultation.invite_method,
      consultation.notified_at,
      consultation.closed_at,
      consultation.created_at,
      consultation.updated_at,
    )
    .run();
  return consultation;
}

export type ConsultationWithCount = ConsultationRecord & { submission_count: number };

export async function listConsultationsByBusiness(
  db: D1Database,
  businessId: string,
): Promise<ConsultationWithCount[]> {
  const { results } = await db
    .prepare(
      "SELECT c.*, (SELECT COUNT(*) FROM consultation_submissions s WHERE s.consultation_id = c.id) AS submission_count FROM consultations c WHERE c.business_id = ? ORDER BY c.created_at DESC",
    )
    .bind(businessId)
    .all<ConsultationWithCount>();
  return results;
}

export async function getBusinessById(
  db: D1Database,
  id: string,
): Promise<BusinessRecord | null> {
  return (
    (await db
      .prepare("SELECT * FROM businesses WHERE id = ?")
      .bind(id)
      .first<BusinessRecord>()) ?? null
  );
}

/** Scoped lookup: a consultation is only returned for its owning business. */
export async function getConsultationForBusiness(
  db: D1Database,
  id: string,
  businessId: string,
): Promise<ConsultationRecord | null> {
  return (
    (await db
      .prepare("SELECT * FROM consultations WHERE id = ? AND business_id = ?")
      .bind(id, businessId)
      .first<ConsultationRecord>()) ?? null
  );
}

export async function getConsultationById(
  db: D1Database,
  id: string,
): Promise<ConsultationRecord | null> {
  return (
    (await db
      .prepare("SELECT * FROM consultations WHERE id = ?")
      .bind(id)
      .first<ConsultationRecord>()) ?? null
  );
}

export async function updateConsultation(
  db: D1Database,
  id: string,
  businessId: string,
  fields: Partial<Pick<ConsultationInput, "title" | "description" | "opens_at" | "closes_at" | "representative_involved" | "representative_name" | "representative_role" | "representative_involved_at" | "invite_method" | "notified_at">>,
  now: string,
): Promise<ConsultationRecord | null> {
  const current = await getConsultationForBusiness(db, id, businessId);
  if (!current) return null;
  const updated: ConsultationRecord = { ...current, ...fields, updated_at: now };
  await db
    .prepare(
      "UPDATE consultations SET title = ?, description = ?, opens_at = ?, closes_at = ?, representative_involved = ?, representative_name = ?, representative_role = ?, representative_involved_at = ?, invite_method = ?, notified_at = ?, updated_at = ? WHERE id = ? AND business_id = ?",
    )
    .bind(
      updated.title,
      updated.description,
      updated.opens_at,
      updated.closes_at,
      updated.representative_involved,
      updated.representative_name,
      updated.representative_role,
      updated.representative_involved_at,
      updated.invite_method,
      updated.notified_at,
      updated.updated_at,
      id,
      businessId,
    )
    .run();
  return updated;
}

export async function closeConsultation(
  db: D1Database,
  id: string,
  businessId: string,
  now: string,
): Promise<boolean> {
  const result = await db
    .prepare(
      "UPDATE consultations SET status = 'closed', closed_at = ?, updated_at = ? WHERE id = ? AND business_id = ? AND status = 'open'",
    )
    .bind(now, now, id, businessId)
    .run();
  return (result.meta.changes ?? 0) === 1;
}

/**
 * Inserts a submission only if no submission with the same dedup hash exists.
 * The guard lives inside the INSERT statement, so concurrent requests cannot
 * both insert. Returns false for a duplicate.
 */
export async function insertSubmissionIfNew(
  db: D1Database,
  consultationId: string,
  submissionHash: string,
  feedbackText: string,
  now: string,
): Promise<boolean> {
  const result = await db
    .prepare(
      "INSERT INTO consultation_submissions (id, consultation_id, submission_hash, feedback_text, themes, created_at) SELECT ?, ?, ?, ?, NULL, ? WHERE NOT EXISTS (SELECT 1 FROM consultation_submissions WHERE consultation_id = ? AND submission_hash = ?)",
    )
    .bind(generateId(), consultationId, submissionHash, feedbackText, now, consultationId, submissionHash)
    .run();
  return (result.meta.changes ?? 0) === 1;
}

export interface SubmissionAggregate {
  total: number;
  first_submitted_at: string | null;
  last_submitted_at: string | null;
}

export async function getSubmissionAggregate(
  db: D1Database,
  consultationId: string,
): Promise<SubmissionAggregate> {
  const row = await db
    .prepare(
      "SELECT COUNT(*) AS total, MIN(created_at) AS first_submitted_at, MAX(created_at) AS last_submitted_at FROM consultation_submissions WHERE consultation_id = ?",
    )
    .bind(consultationId)
    .first<SubmissionAggregate>();
  return row ?? { total: 0, first_submitted_at: null, last_submitted_at: null };
}

export async function listSummariesByBusiness(
  db: D1Database,
  businessId: string,
): Promise<ConsultationSummaryRecord[]> {
  const { results } = await db
    .prepare(
      "SELECT s.* FROM consultation_summaries s JOIN consultations c ON c.id = s.consultation_id WHERE c.business_id = ? ORDER BY s.created_at DESC",
    )
    .bind(businessId)
    .all<ConsultationSummaryRecord>();
  return results;
}

export async function listPaymentsByBusiness(
  db: D1Database,
  businessId: string,
): Promise<PaymentRecord[]> {
  const { results } = await db
    .prepare("SELECT * FROM payments WHERE business_id = ? ORDER BY created_at DESC")
    .bind(businessId)
    .all<PaymentRecord>();
  return results;
}

export async function listRemindersByBusiness(
  db: D1Database,
  businessId: string,
): Promise<ReviewReminderRecord[]> {
  const { results } = await db
    .prepare(
      "SELECT r.* FROM review_reminders r JOIN policies p ON p.id = r.policy_id WHERE p.business_id = ? ORDER BY r.scheduled_at DESC",
    )
    .bind(businessId)
    .all<ReviewReminderRecord>();
  return results;
}

/** Deletes consultation responses older than the retention cutoff. */
export async function deleteSubmissionsBefore(db: D1Database, cutoff: string): Promise<number> {
  const result = await db
    .prepare("DELETE FROM consultation_submissions WHERE created_at < ?")
    .bind(cutoff)
    .run();
  return result.meta.changes ?? 0;
}

export async function deleteExpiredSessions(db: D1Database, now: string): Promise<number> {
  const result = await db.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now).run();
  return result.meta.changes ?? 0;
}

export async function deleteExpiredResetTokens(db: D1Database, now: string): Promise<number> {
  const result = await db
    .prepare("DELETE FROM password_reset_tokens WHERE expires_at <= ?")
    .bind(now)
    .run();
  return result.meta.changes ?? 0;
}

export interface ReviewReminderRecord {
  id: string;
  policy_id: string;
  reminder_type: string;
  scheduled_at: string;
  sent_at: string | null;
  status: string;
  created_at: string;
}

export interface DueReminderRow extends ReviewReminderRecord {
  policy_type: string;
  version: number;
  next_review_date: string;
  business_name: string;
  email: string;
}

export async function createReviewReminder(
  db: D1Database,
  policyId: string,
  reminderType: string,
  scheduledAt: string,
  now: string,
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO review_reminders (id, policy_id, reminder_type, scheduled_at, sent_at, status, created_at) VALUES (?, ?, ?, ?, NULL, 'scheduled', ?)",
    )
    .bind(generateId(), policyId, reminderType, scheduledAt, now)
    .run();
}

/** Reminders that are scheduled and due, with the recipient details joined in. */
export async function listDueReminders(
  db: D1Database,
  now: string,
  limit = 100,
): Promise<DueReminderRow[]> {
  const { results } = await db
    .prepare(
      "SELECT r.*, p.policy_type, p.version, p.next_review_date, b.name AS business_name, u.email FROM review_reminders r JOIN policies p ON p.id = r.policy_id JOIN businesses b ON b.id = p.business_id JOIN users u ON u.id = b.user_id WHERE r.status = 'scheduled' AND r.scheduled_at <= ? ORDER BY r.scheduled_at ASC LIMIT ?",
    )
    .bind(now, limit)
    .all<DueReminderRow>();
  return results;
}

export async function markReminderSent(db: D1Database, id: string, now: string): Promise<void> {
  await db
    .prepare("UPDATE review_reminders SET status = 'sent', sent_at = ? WHERE id = ? AND status = 'scheduled'")
    .bind(now, id)
    .run();
}

export async function markReminderFailed(db: D1Database, id: string): Promise<void> {
  await db
    .prepare("UPDATE review_reminders SET status = 'failed' WHERE id = ? AND status = 'scheduled'")
    .bind(id)
    .run();
}

/** Drops never-sent reminders for a superseded policy after an early review. */
export async function deleteUnsentRemindersForPolicy(
  db: D1Database,
  policyId: string,
): Promise<void> {
  await db
    .prepare("DELETE FROM review_reminders WHERE policy_id = ? AND sent_at IS NULL")
    .bind(policyId)
    .run();
}

export async function listRemindersForPolicy(
  db: D1Database,
  policyId: string,
): Promise<ReviewReminderRecord[]> {
  const { results } = await db
    .prepare("SELECT * FROM review_reminders WHERE policy_id = ? ORDER BY scheduled_at ASC")
    .bind(policyId)
    .all<ReviewReminderRecord>();
  return results;
}

export interface PolicyRecord {
  id: string;
  business_id: string;
  consultation_id: string | null;
  policy_type: string;
  version: number;
  content: string;
  status: string;
  finalised_at: string | null;
  next_review_date: string | null;
  created_at: string;
  updated_at: string;
}

export async function getPolicyForBusiness(
  db: D1Database,
  id: string,
  businessId: string,
): Promise<PolicyRecord | null> {
  return (
    (await db
      .prepare("SELECT * FROM policies WHERE id = ? AND business_id = ?")
      .bind(id, businessId)
      .first<PolicyRecord>()) ?? null
  );
}

export async function listPoliciesByBusiness(
  db: D1Database,
  businessId: string,
): Promise<PolicyRecord[]> {
  const { results } = await db
    .prepare("SELECT * FROM policies WHERE business_id = ? ORDER BY created_at DESC")
    .bind(businessId)
    .all<PolicyRecord>();
  return results;
}

export async function getMaxPolicyVersion(
  db: D1Database,
  businessId: string,
  policyType: string,
): Promise<number> {
  const row = await db
    .prepare("SELECT MAX(version) AS version FROM policies WHERE business_id = ? AND policy_type = ?")
    .bind(businessId, policyType)
    .first<{ version: number | null }>();
  return row?.version ?? 0;
}

export async function createPolicy(
  db: D1Database,
  businessId: string,
  consultationId: string | null,
  policyType: string,
  version: number,
  content: string,
  now: string,
): Promise<PolicyRecord> {
  const policy: PolicyRecord = {
    id: generateId(),
    business_id: businessId,
    consultation_id: consultationId,
    policy_type: policyType,
    version,
    content,
    status: "draft",
    finalised_at: null,
    next_review_date: null,
    created_at: now,
    updated_at: now,
  };
  await db
    .prepare(
      "INSERT INTO policies (id, business_id, consultation_id, policy_type, version, content, status, finalised_at, next_review_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'draft', NULL, NULL, ?, ?)",
    )
    .bind(policy.id, businessId, consultationId, policyType, version, content, now, now)
    .run();
  return policy;
}

export async function updatePolicyContent(
  db: D1Database,
  id: string,
  businessId: string,
  content: string,
  now: string,
): Promise<boolean> {
  const result = await db
    .prepare(
      "UPDATE policies SET content = ?, updated_at = ? WHERE id = ? AND business_id = ? AND status = 'draft'",
    )
    .bind(content, now, id, businessId)
    .run();
  return (result.meta.changes ?? 0) === 1;
}

export async function finalisePolicy(
  db: D1Database,
  id: string,
  businessId: string,
  finalisedAt: string,
  nextReviewDate: string,
): Promise<boolean> {
  const result = await db
    .prepare(
      "UPDATE policies SET status = 'final', finalised_at = ?, next_review_date = ?, updated_at = ? WHERE id = ? AND business_id = ? AND status = 'draft'",
    )
    .bind(finalisedAt, nextReviewDate, finalisedAt, id, businessId)
    .run();
  return (result.meta.changes ?? 0) === 1;
}

export interface ConsultationSummaryRecord {
  id: string;
  consultation_id: string;
  summary_text: string;
  themes_json: string | null;
  agreement_areas: string | null;
  disagreement_areas: string | null;
  published_at: string | null;
  created_at: string;
}

export async function getSubmissionTexts(
  db: D1Database,
  consultationId: string,
): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT feedback_text FROM consultation_submissions WHERE consultation_id = ?")
    .bind(consultationId)
    .all<{ feedback_text: string }>();
  return results.map((row) => row.feedback_text);
}

export async function getSummaryByConsultationId(
  db: D1Database,
  consultationId: string,
): Promise<ConsultationSummaryRecord | null> {
  return (
    (await db
      .prepare("SELECT * FROM consultation_summaries WHERE consultation_id = ?")
      .bind(consultationId)
      .first<ConsultationSummaryRecord>()) ?? null
  );
}

export async function upsertSummary(
  db: D1Database,
  consultationId: string,
  summaryText: string,
  themesJson: string,
  agreementAreas: string,
  disagreementAreas: string,
  now: string,
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO consultation_summaries (id, consultation_id, summary_text, themes_json, agreement_areas, disagreement_areas, published_at, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?) ON CONFLICT(consultation_id) DO UPDATE SET summary_text = excluded.summary_text, themes_json = excluded.themes_json, agreement_areas = excluded.agreement_areas, disagreement_areas = excluded.disagreement_areas",
    )
    .bind(generateId(), consultationId, summaryText, themesJson, agreementAreas, disagreementAreas, now)
    .run();
}

export async function updateSummaryText(
  db: D1Database,
  consultationId: string,
  summaryText: string,
): Promise<boolean> {
  const result = await db
    .prepare(
      "UPDATE consultation_summaries SET summary_text = ? WHERE consultation_id = ? AND published_at IS NULL",
    )
    .bind(summaryText, consultationId)
    .run();
  return (result.meta.changes ?? 0) === 1;
}

export async function publishSummary(
  db: D1Database,
  consultationId: string,
  now: string,
): Promise<boolean> {
  const result = await db
    .prepare(
      "UPDATE consultation_summaries SET published_at = ? WHERE consultation_id = ? AND published_at IS NULL",
    )
    .bind(now, consultationId)
    .run();
  return (result.meta.changes ?? 0) === 1;
}

export async function markConsultationPublished(
  db: D1Database,
  id: string,
  businessId: string,
  now: string,
): Promise<void> {
  await db
    .prepare(
      "UPDATE consultations SET status = 'published', updated_at = ? WHERE id = ? AND business_id = ?",
    )
    .bind(now, id, businessId)
    .run();
}

export interface PaymentRecord {
  id: string;
  business_id: string | null;
  stripe_session_id: string;
  stripe_payment_intent: string | null;
  amount: number;
  currency: string;
  status: string;
  created_at: string;
}

export async function getPaymentBySessionId(
  db: D1Database,
  sessionId: string,
): Promise<PaymentRecord | null> {
  return (
    (await db
      .prepare("SELECT * FROM payments WHERE stripe_session_id = ?")
      .bind(sessionId)
      .first<PaymentRecord>()) ?? null
  );
}

/** Records a checkout session without granting access; idempotent by session ID. */
export async function createPendingPayment(
  db: D1Database,
  sessionId: string,
  amount: number,
  currency: string,
  paymentIntent: string | null,
  now: string,
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO payments (id, business_id, stripe_session_id, stripe_payment_intent, amount, currency, status, created_at) VALUES (?, NULL, ?, ?, ?, ?, 'pending', ?) ON CONFLICT(stripe_session_id) DO NOTHING",
    )
    .bind(generateId(), sessionId, paymentIntent, amount, currency, now)
    .run();
}

export async function confirmPayment(
  db: D1Database,
  sessionId: string,
  businessId: string,
  paymentIntent: string | null,
): Promise<void> {
  await db
    .prepare(
      "UPDATE payments SET status = 'confirmed', business_id = ?, stripe_payment_intent = COALESCE(?, stripe_payment_intent) WHERE stripe_session_id = ?",
    )
    .bind(businessId, paymentIntent, sessionId)
    .run();
}

export async function getLatestPaymentByBusinessId(
  db: D1Database,
  businessId: string,
): Promise<PaymentRecord | null> {
  return (
    (await db
      .prepare("SELECT * FROM payments WHERE business_id = ? ORDER BY created_at DESC LIMIT 1")
      .bind(businessId)
      .first<PaymentRecord>()) ?? null
  );
}

/** True when the business has at least one Stripe-confirmed payment. */
export async function hasConfirmedPayment(db: D1Database, businessId: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 AS ok FROM payments WHERE business_id = ? AND status = 'confirmed' LIMIT 1")
    .bind(businessId)
    .first();
  return row !== null;
}

export interface ThemeOutcomeRecord {
  consultation_id: string;
  theme: string;
  response_text: string;
  updated_at: string;
}

/** Owner-written response/outcome for one consultation theme point. */
export async function upsertThemeOutcome(
  db: D1Database,
  consultationId: string,
  theme: string,
  responseText: string,
  now: string,
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO consultation_theme_outcomes (consultation_id, theme, response_text, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(consultation_id, theme) DO UPDATE SET response_text = excluded.response_text, updated_at = excluded.updated_at",
    )
    .bind(consultationId, theme, responseText, now)
    .run();
}

export async function deleteThemeOutcome(
  db: D1Database,
  consultationId: string,
  theme: string,
): Promise<void> {
  await db
    .prepare("DELETE FROM consultation_theme_outcomes WHERE consultation_id = ? AND theme = ?")
    .bind(consultationId, theme)
    .run();
}

/** Map of theme id -> owner-written outcome text for a consultation. */
export async function listThemeOutcomes(
  db: D1Database,
  consultationId: string,
): Promise<Record<string, string>> {
  const { results } = await db
    .prepare("SELECT theme, response_text FROM consultation_theme_outcomes WHERE consultation_id = ?")
    .bind(consultationId)
    .all<ThemeOutcomeRecord>();
  const outcomes: Record<string, string> = {};
  for (const row of results) outcomes[row.theme] = row.response_text;
  return outcomes;
}

/** All owner theme outcomes for a business's consultations (data export). */
export async function listThemeOutcomesByBusiness(
  db: D1Database,
  businessId: string,
): Promise<ThemeOutcomeRecord[]> {
  const { results } = await db
    .prepare(
      "SELECT o.consultation_id, o.theme, o.response_text, o.updated_at FROM consultation_theme_outcomes o JOIN consultations c ON c.id = o.consultation_id WHERE c.business_id = ? ORDER BY o.consultation_id, o.theme",
    )
    .bind(businessId)
    .all<ThemeOutcomeRecord>();
  return results;
}

/** Publishes owner responses to staff (once only). Returns false if already published. */
export async function publishThemeOutcomes(
  db: D1Database,
  consultationId: string,
  now: string,
): Promise<boolean> {
  const result = await db
    .prepare(
      "UPDATE consultations SET outcomes_published_at = ? WHERE id = ? AND outcomes_published_at IS NULL",
    )
    .bind(now, consultationId)
    .run();
  return (result.meta.changes ?? 0) === 1;
}

/**
 * Creates a placeholder business for a paying customer unless one already
 * exists for the user. NOT NULL profile fields are filled with explicit
 * placeholders that onboarding replaces; the WHERE NOT EXISTS guard keeps
 * concurrent webhook deliveries from creating duplicates.
 */
export async function createPlaceholderBusiness(
  db: D1Database,
  userId: string,
  name: string,
  now: string,
): Promise<BusinessRecord | null> {
  const id = generateId();
  await db
    .prepare(
      "INSERT INTO businesses (id, user_id, name, business_type, workplace_location, jurisdiction, worker_count, tipping_arrangements, existing_policy_status, consultation_required, created_at, updated_at) SELECT ?, ?, ?, 'unknown', 'Not provided', 'Unsure', 0, NULL, NULL, NULL, ?, ? WHERE NOT EXISTS (SELECT 1 FROM businesses WHERE user_id = ?)",
    )
    .bind(id, userId, name, now, now, userId)
    .run();
  return getBusinessByUserId(db, userId);
}

export async function getBusinessByUserId(
  db: D1Database,
  userId: string,
): Promise<BusinessRecord | null> {
  return (
    (await db
      .prepare("SELECT * FROM businesses WHERE user_id = ?")
      .bind(userId)
      .first<BusinessRecord>()) ?? null
  );
}

export async function upsertBusiness(
  db: D1Database,
  userId: string,
  input: BusinessInput,
  now: string,
): Promise<BusinessRecord> {
  const existing = await getBusinessByUserId(db, userId);
  if (existing) {
    const updated: BusinessRecord = { ...existing, ...input, updated_at: now };
    await db
      .prepare(
        "UPDATE businesses SET name = ?, business_type = ?, workplace_location = ?, jurisdiction = ?, worker_count = ?, tipping_arrangements = ?, existing_policy_status = ?, consultation_required = ?, updated_at = ? WHERE id = ? AND user_id = ?",
      )
      .bind(
        updated.name,
        updated.business_type,
        updated.workplace_location,
        updated.jurisdiction,
        updated.worker_count,
        updated.tipping_arrangements,
        updated.existing_policy_status,
        updated.consultation_required,
        updated.updated_at,
        updated.id,
        userId,
      )
      .run();
    return updated;
  }

  const business: BusinessRecord = {
    id: generateId(),
    user_id: userId,
    ...input,
    created_at: now,
    updated_at: now,
  };
  await db
    .prepare(
      "INSERT INTO businesses (id, user_id, name, business_type, workplace_location, jurisdiction, worker_count, tipping_arrangements, existing_policy_status, consultation_required, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(
      business.id,
      business.user_id,
      business.name,
      business.business_type,
      business.workplace_location,
      business.jurisdiction,
      business.worker_count,
      business.tipping_arrangements,
      business.existing_policy_status,
      business.consultation_required,
      business.created_at,
      business.updated_at,
    )
    .run();
  return business;
}
