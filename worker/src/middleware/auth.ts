import { sha256Hex } from "../lib/crypto";
import { getSessionByTokenHash, getUserById, type PublicUser, type SessionRecord, toPublicUser, type UserRecord } from "../lib/db";
import { errorResponse } from "./errors";
import type { Env } from "../index";

const SESSION_IDLE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const SESSION_ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export interface AuthContext {
  user: PublicUser;
  session: SessionRecord;
}

export type AuthResult = AuthContext | Response;

export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get("Authorization");
  if (!header) return null;
  const match = /^Bearer\s+([0-9a-f]{64})$/i.exec(header.trim());
  return match?.[1]?.toLowerCase() ?? null;
}

export function isSessionValid(session: SessionRecord, nowMs: number): boolean {
  const expiresAt = Date.parse(session.expires_at);
  const createdAt = Date.parse(session.created_at);
  if (!Number.isFinite(expiresAt) || !Number.isFinite(createdAt)) return false;
  return expiresAt > nowMs && createdAt + SESSION_ABSOLUTE_MS > nowMs;
}

/**
 * Verifies the opaque Bearer session token against its SHA-256 hash in D1.
 * Returns 401 Response on missing, invalid or expired sessions.
 *
 * M2 limitation: sessions have a fixed 7-day expiry from creation rather than
 * a sliding 7-day idle window; the 30-day absolute cap is enforced via created_at.
 */
export async function requireAuth(request: Request, env: Env): Promise<AuthResult> {
  const token = extractBearerToken(request);
  if (!token) {
    return errorResponse("Authentication required", "UNAUTHORIZED", 401);
  }

  const tokenHash = await sha256Hex(token);
  const session = await getSessionByTokenHash(env.DB, tokenHash);
  if (!session || !isSessionValid(session, Date.now())) {
    return errorResponse("Invalid or expired session", "UNAUTHORIZED", 401);
  }

  const user: UserRecord | null = await getUserById(env.DB, session.user_id);
  if (!user) {
    return errorResponse("Invalid or expired session", "UNAUTHORIZED", 401);
  }

  return { user: toPublicUser(user), session };
}

export function isResponse(value: AuthResult): value is Response {
  return value instanceof Response;
}
