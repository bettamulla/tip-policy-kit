import { sha256Hex } from "../lib/crypto";
import { getSessionByTokenHash, getUserById, type PublicUser, type SessionRecord, toPublicUser, type UserRecord } from "../lib/db";
import { errorResponse } from "./errors";
import type { Env } from "../index";

const SESSION_IDLE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const SESSION_ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const DEV_NO_AUTH_USER_ID = "00000000-0000-4000-8000-000000000001";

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
  // TEMPORARY local testing only: DEV_NO_AUTH=true in worker/.dev.vars
  // (never production) treats every request as a seeded local owner with
  // no login. Remove this branch and the flag before launch.
  if (env.DEV_NO_AUTH === "true") {
    const now = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO users (id, email, password_hash, role, created_at, updated_at) VALUES (?, ?, ?, 'business_owner', ?, ?) ON CONFLICT(id) DO NOTHING",
    )
      .bind(DEV_NO_AUTH_USER_ID, "local@test.dev", "dev-no-auth", now, now)
      .run();
    const user = await getUserById(env.DB, DEV_NO_AUTH_USER_ID);
    if (user) {
      return {
        user: toPublicUser(user),
        session: {
          id: "dev-no-auth-session",
          user_id: DEV_NO_AUTH_USER_ID,
          token_hash: "",
          expires_at: new Date(Date.now() + SESSION_IDLE_MS).toISOString(),
          created_at: now,
        },
      };
    }
  }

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

export function isResponse(value: unknown): value is Response {
  return value instanceof Response;
}
