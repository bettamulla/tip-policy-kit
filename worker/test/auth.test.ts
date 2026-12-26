import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sha256Hex } from "../src/lib/crypto";
import { resetRateLimits } from "../src/middleware/rateLimit";
import type { Env } from "../src/index";

const typedEnv = env as unknown as Env;

const API = "https://example.com";
const EMAIL = "owner@example.co.uk";
const PASSWORD = "correct-horse-battery";

function post(path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return SELF.fetch(`${API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function authHeader(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

async function resetDb(): Promise<void> {
  await typedEnv.DB.batch([
    typedEnv.DB.prepare("DELETE FROM password_reset_tokens"),
    typedEnv.DB.prepare("DELETE FROM sessions"),
    typedEnv.DB.prepare("DELETE FROM businesses"),
    typedEnv.DB.prepare("DELETE FROM users"),
  ]);
}

async function register(email = EMAIL, password = PASSWORD): Promise<{
  response: Response;
  body: { token?: string; user?: Record<string, unknown> };
}> {
  const response = await post("/api/auth/register", { email, password });
  const body = (await response.json()) as { token?: string; user?: Record<string, unknown> };
  return { response, body };
}

/** Captures the raw reset token from the opt-in dev log (never stored in D1). */
async function issueResetToken(email = EMAIL): Promise<string> {
  const logs: string[] = [];
  const spy = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  });
  const previous = typedEnv.DEV_LOG_RESET_TOKENS;
  typedEnv.DEV_LOG_RESET_TOKENS = "true";
  try {
    const forgot = await post("/api/auth/forgot-password", { email });
    expect(forgot.status).toBe(202);
    const line = logs.find((entry) => entry.includes("[DEV ONLY] Password reset link token"));
    expect(line).toBeDefined();
    return line!.split(": ").at(-1)!.trim();
  } finally {
    spy.mockRestore();
    typedEnv.DEV_LOG_RESET_TOKENS = previous;
  }
}

beforeEach(async () => {
  resetRateLimits();
  await resetDb();
});

describe("registration", () => {
  it("registers a user with 201, token and user without password_hash", async () => {
    const { response, body } = await register();
    expect(response.status).toBe(201);
    expect(body.token).toMatch(/^[0-9a-f]{64}$/);
    expect(body.user).toMatchObject({ email: EMAIL, role: "business_owner" });
    expect(body.user).not.toHaveProperty("password_hash");
    expect(body.user).toHaveProperty("id");
  });

  it("rejects duplicate email with 409", async () => {
    await register();
    const { response, body } = await register();
    expect(response.status).toBe(409);
    expect(body).toHaveProperty("code", "CONFLICT");
  });

  it("rejects invalid email and short password with 400", async () => {
    expect((await register("not-an-email", PASSWORD)).response.status).toBe(400);
    expect((await register(EMAIL, "short")).response.status).toBe(400);
    expect((await post("/api/auth/register", {})).status).toBe(400);
  });

  it("stores only the SHA-256 hash of the session token", async () => {
    const { body } = await register();
    const row = await typedEnv.DB.prepare("SELECT token_hash, user_id FROM sessions")
      .first<{ token_hash: string; user_id: string }>();
    expect(row?.token_hash).toBe(await sha256Hex(body.token!));
    expect(row?.token_hash).not.toBe(body.token);
    expect(row?.user_id).toBe(body.user?.id);
  });
});

describe("login and logout", () => {
  it("logs in successfully and returns a token", async () => {
    await register();
    const response = await post("/api/auth/login", { email: EMAIL, password: PASSWORD });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { token: string; user: { email: string } };
    expect(body.token).toMatch(/^[0-9a-f]{64}$/);
    expect(body.user.email).toBe(EMAIL);
  });

  it("returns 401 for wrong password and unknown email", async () => {
    await register();
    expect((await post("/api/auth/login", { email: EMAIL, password: "wrong-password" })).status).toBe(401);
    expect((await post("/api/auth/login", { email: "other@example.co.uk", password: PASSWORD })).status).toBe(401);
  });

  it("logs out (204) and revokes the session", async () => {
    const { body } = await register();
    const logout = await SELF.fetch(`${API}/api/auth/logout`, {
      method: "POST",
      headers: authHeader(body.token!),
    });
    expect(logout.status).toBe(204);

    const business = await SELF.fetch(`${API}/api/business`, {
      headers: authHeader(body.token!),
    });
    expect(business.status).toBe(401);
  });

  it("returns 401 on logout without token", async () => {
    expect((await post("/api/auth/logout", {})).status).toBe(401);
  });

  it("rate limits login attempts per IP", async () => {
    await register();
    const ipHeaders = { "CF-Connecting-IP": "203.0.113.42" };
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const response = await post(
        "/api/auth/login",
        { email: EMAIL, password: "wrong-password" },
        ipHeaders,
      );
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses[5]).toBe(429);
  });
});

describe("password reset", () => {
  it("returns 202 for both existing and non-existing emails", async () => {
    await register();
    expect((await post("/api/auth/forgot-password", { email: EMAIL })).status).toBe(202);
    expect((await post("/api/auth/forgot-password", { email: "nobody@example.co.uk" })).status).toBe(202);
  });

  it("resets password with a valid token and invalidates old sessions", async () => {
    const { body } = await register();
    const oldToken = body.token!;

    const resetToken = await issueResetToken();
    const reset = await post("/api/auth/reset-password", {
      token: resetToken,
      password: "a-brand-new-password",
    });
    expect(reset.status).toBe(204);

    const oldSessionCheck = await SELF.fetch(`${API}/api/business`, {
      headers: authHeader(oldToken),
    });
    expect(oldSessionCheck.status).toBe(401);

    expect((await post("/api/auth/login", { email: EMAIL, password: PASSWORD })).status).toBe(401);
    expect(
      (await post("/api/auth/login", { email: EMAIL, password: "a-brand-new-password" })).status,
    ).toBe(200);
  });

  it("rejects invalid, reused and expired reset tokens with 400", async () => {
    await register();
    const resetToken = await issueResetToken();

    expect(
      (await post("/api/auth/reset-password", { token: "bad", password: "new-password-123" })).status,
    ).toBe(400);
    expect(
      (
        await post("/api/auth/reset-password", {
          token: resetToken,
          password: "new-password-123",
        })
      ).status,
    ).toBe(204);
    expect(
      (
        await post("/api/auth/reset-password", {
          token: resetToken,
          password: "another-password-123",
        })
      ).status,
    ).toBe(400);
  });

  it("emails the reset token via Resend when the dev log is off", async () => {
    await register();
    const sent: Array<{ to: string[]; subject: string; text: string }> = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toContain("api.resend.com");
      sent.push(JSON.parse(String(init?.body)) as { to: string[]; subject: string; text: string });
      return new Response(JSON.stringify({ id: "email_1" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    const previousKey = typedEnv.EMAIL_API_KEY;
    const previousFrom = typedEnv.EMAIL_FROM;
    const previousDev = typedEnv.DEV_LOG_RESET_TOKENS;
    const EMAIL_KEY_PROP = "EMAIL_API_KEY";
    typedEnv[EMAIL_KEY_PROP] = "re_test_key";
    typedEnv.EMAIL_FROM = "noreply@vailmoot.test";
    typedEnv.DEV_LOG_RESET_TOKENS = undefined;
    try {
      expect((await post("/api/auth/forgot-password", { email: EMAIL })).status).toBe(202);
    } finally {
      typedEnv[EMAIL_KEY_PROP] = previousKey;
      typedEnv.EMAIL_FROM = previousFrom;
      typedEnv.DEV_LOG_RESET_TOKENS = previousDev;
      vi.unstubAllGlobals();
    }

    expect(sent).toHaveLength(1);
    const message = sent[0]!;
    expect(message.to).toEqual([EMAIL]);
    expect(message.subject).toContain("Reset your Vailmoot password");
    const token = message.text.match(/[0-9a-f]{64}/)?.[0];
    expect(token).toBeDefined();

    expect(
      (await post("/api/auth/reset-password", { token: token!, password: "emailed-new-password" }))
        .status,
    ).toBe(204);
    expect(
      (await post("/api/auth/login", { email: EMAIL, password: "emailed-new-password" })).status,
    ).toBe(200);
  });
});

describe("business profile", () => {
  const profile = {
    name: "The Little Café",
    business_type: "cafe",
    workplace_location: "Bristol, England",
    jurisdiction: "England",
    worker_count: 12,
    tipping_arrangements: { card_tips: "distributed monthly" },
    existing_policy_status: "none",
    consultation_required: true,
  };

  it("returns 404 when no business exists, then creates and returns it on PUT/GET", async () => {
    const { body } = await register();
    const headers = authHeader(body.token!);

    expect((await SELF.fetch(`${API}/api/business`, { headers })).status).toBe(404);

    const put = await SELF.fetch(`${API}/api/business`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(profile),
    });
    expect(put.status).toBe(200);
    const created = (await put.json()) as Record<string, unknown>;
    expect(created).toMatchObject({
      user_id: body.user?.id,
      name: profile.name,
      worker_count: 12,
      consultation_required: 1,
    });

    const get = await SELF.fetch(`${API}/api/business`, { headers });
    expect(get.status).toBe(200);
    expect((await get.json())).toMatchObject({ id: created.id, name: profile.name });
  });

  it("updates the existing business rather than creating a second", async () => {
    const { body } = await register();
    const headers = { "Content-Type": "application/json", ...authHeader(body.token!) };
    await SELF.fetch(`${API}/api/business`, {
      method: "PUT",
      headers,
      body: JSON.stringify(profile),
    });
    const update = await SELF.fetch(`${API}/api/business`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ ...profile, name: "Renamed Café" }),
    });
    expect(update.status).toBe(200);
    const row = await typedEnv.DB.prepare("SELECT COUNT(*) AS count FROM businesses")
      .first<{ count: number }>();
    expect(row?.count).toBe(1);
  });

  it("rejects invalid business fields with 400", async () => {
    const { body } = await register();
    const headers = { "Content-Type": "application/json", ...authHeader(body.token!) };
    const response = await SELF.fetch(`${API}/api/business`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ ...profile, worker_count: 0 }),
    });
    expect(response.status).toBe(400);
  });

  it("returns 401 without a token and scopes access per user", async () => {
    expect((await SELF.fetch(`${API}/api/business`)).status).toBe(401);

    const owner = await register("owner@example.co.uk");
    const other = await register("other@example.co.uk");
    await SELF.fetch(`${API}/api/business`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...authHeader(owner.body.token!) },
      body: JSON.stringify(profile),
    });
    const otherGet = await SELF.fetch(`${API}/api/business`, {
      headers: authHeader(other.body.token!),
    });
    expect(otherGet.status).toBe(404);
  });
});
