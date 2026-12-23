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
