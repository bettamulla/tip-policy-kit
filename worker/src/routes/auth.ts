import { generateToken, hashPassword, sha256Hex, verifyPassword } from "../lib/crypto";
import {
  consumeResetToken,
  createResetToken,
  createSession,
  createUser,
  deleteSession,
  getUserByEmail,
  isUniqueConstraintError,
  toPublicUser,
} from "../lib/db";
import { sendTransactionalEmail } from "../lib/email";
import {
  parseJsonBody,
  validateEmail,
  validatePassword,
  ValidationError,
} from "../lib/validation";
import { isResponse, requireAuth } from "../middleware/auth";
import { errorResponse, jsonResponse } from "../middleware/errors";
import { loginRateLimit } from "../middleware/rateLimit";
import type { Env } from "../index";

const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const RESET_TOKEN_LIFETIME_MS = 60 * 60 * 1000;

async function issueSession(env: Env, userId: string, now: string): Promise<string> {
  const token = generateToken();
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(Date.parse(now) + SESSION_LIFETIME_MS).toISOString();
  await createSession(env.DB, userId, tokenHash, expiresAt, now);
  return token;
}

export async function handleAuthRequest(request: Request, env: Env): Promise<Response> {
  const path = new URL(request.url).pathname;
  const method = request.method;

  if (method === "POST" && path === "/api/auth/register") {
    return register(request, env);
  }
  if (method === "POST" && path === "/api/auth/login") {
    return login(request, env);
  }
  if (method === "POST" && path === "/api/auth/logout") {
    return logout(request, env);
  }
  if (method === "POST" && path === "/api/auth/forgot-password") {
    return forgotPassword(request, env);
  }
  if (method === "POST" && path === "/api/auth/reset-password") {
    return resetPassword(request, env);
  }
  return errorResponse("Not found", "NOT_FOUND", 404);
}

async function register(request: Request, env: Env): Promise<Response> {
  try {
    const body = await parseJsonBody(request);
    const email = validateEmail(body.email);
    const password = validatePassword(body.password);
    const now = new Date().toISOString();

    if (await getUserByEmail(env.DB, email)) {
      return errorResponse("An account with this email already exists", "CONFLICT", 409);
    }

    const passwordHash = await hashPassword(password);
    let user;
    try {
      user = await createUser(env.DB, email, passwordHash, now);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return errorResponse("An account with this email already exists", "CONFLICT", 409);
      }
      throw error;
    }

    const token = await issueSession(env, user.id, now);
    return jsonResponse({ token, user: toPublicUser(user) }, 201);
  } catch (error) {
    if (error instanceof ValidationError) {
      return errorResponse(error.message, "VALIDATION_ERROR", 400);
    }
    throw error;
  }
}

async function login(request: Request, env: Env): Promise<Response> {
  const limited = loginRateLimit(request);
  if (limited) return limited;

  try {
    const body = await parseJsonBody(request);
    const email = validateEmail(body.email);
    const password = validatePassword(body.password);

    const user = await getUserByEmail(env.DB, email);
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return errorResponse("Invalid email or password", "INVALID_CREDENTIALS", 401);
    }

    const now = new Date().toISOString();
    const token = await issueSession(env, user.id, now);
    return jsonResponse({ token, user: toPublicUser(user) });
  } catch (error) {
    if (error instanceof ValidationError) {
      return errorResponse(error.message, "VALIDATION_ERROR", 400);
    }
    throw error;
  }
}

async function logout(request: Request, env: Env): Promise<Response> {
  const auth = await requireAuth(request, env);
  if (isResponse(auth)) return auth;
  await deleteSession(env.DB, auth.session.id);
  return new Response(null, { status: 204 });
}

async function forgotPassword(request: Request, env: Env): Promise<Response> {
  try {
    const body = await parseJsonBody(request);
    const email = validateEmail(body.email);
    const user = await getUserByEmail(env.DB, email);

    if (user) {
      const now = new Date().toISOString();
      const token = generateToken();
      const tokenHash = await sha256Hex(token);
      const expiresAt = new Date(Date.parse(now) + RESET_TOKEN_LIFETIME_MS).toISOString();
      await createResetToken(env.DB, user.id, tokenHash, expiresAt, now);

      // Local development only: opt-in via DEV_LOG_RESET_TOKENS=true.
      if (env.DEV_LOG_RESET_TOKENS === "true") {
        console.log(`[DEV ONLY] Password reset link token for ${email}: ${token}`);
      }

      const base = env.PAGES_ORIGIN?.replace(/\/+$/, "");
      const text = [
        "You (or someone using your email) asked to reset the password for your Vailmoot account.",
        "",
        "Set a new password here:",
        base
          ? `${base}/login.html?token=${token}`
          : "(open the Vailmoot login page and choose Reset password)",
        "",
        "Or paste this reset token into the reset form:",
        token,
        "",
        "The token expires in 1 hour. If you did not ask for this, ignore this email.",
      ].join("\n");
      const delivered = await sendTransactionalEmail(
        env,
        email,
        "Reset your Vailmoot password",
        text,
      );
      if (delivered !== "sent") {
        console.warn(`Password reset email not delivered (${delivered}) for ${email}`);
      }
    }

    return jsonResponse({ accepted: true }, 202);
  } catch (error) {
    if (error instanceof ValidationError) {
      return errorResponse(error.message, "VALIDATION_ERROR", 400);
    }
    throw error;
  }
}

async function resetPassword(request: Request, env: Env): Promise<Response> {
  try {
    const body = await parseJsonBody(request);
    const token = body.token;
    if (typeof token !== "string" || !/^[0-9a-f]{64}$/i.test(token)) {
      return errorResponse("Invalid or expired reset token", "INVALID_TOKEN", 400);
    }
    const password = validatePassword(body.password);
    const tokenHash = await sha256Hex(token.toLowerCase());
    const now = new Date().toISOString();

    const userId = await consumeResetToken(env.DB, tokenHash, now);
    if (!userId) {
      return errorResponse("Invalid or expired reset token", "INVALID_TOKEN", 400);
    }

    const passwordHash = await hashPassword(password);
    const results = await env.DB.batch([
      env.DB.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").bind(
        passwordHash,
        now,
        userId,
      ),
      env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId),
    ]);
    if ((results[0]?.meta.changes ?? 0) !== 1) {
      return errorResponse("Invalid or expired reset token", "INVALID_TOKEN", 400);
    }

    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof ValidationError) {
      return errorResponse(error.message, "VALIDATION_ERROR", 400);
    }
    throw error;
  }
}
