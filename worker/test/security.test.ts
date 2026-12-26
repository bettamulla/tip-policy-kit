/**
 * Security audit suite (Milestone 10): authentication bypass, IDOR,
 * injection, stored XSS handling, payload limits and consultation-URL
 * penetration tests. Complements the per-feature tests in the other files.
 */
import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Env } from "../src/index";

const typedEnv = env as unknown as Env;
const API = "https://example.com";
const PASSWORD = "security-password-123";

interface Token {
  token: string;
}

async function register(email: string): Promise<string> {
  const response = await SELF.fetch(`${API}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  return ((await response.json()) as Token).token;
}

async function seedBusiness(token: string, name: string): Promise<void> {
  const response = await SELF.fetch(`${API}/api/business`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      name,
      business_type: "cafe",
      workplace_location: "Norwich, England",
      jurisdiction: "England",
      worker_count: 7,
    }),
  });
  expect(response.status).toBe(200);
  const business = (await response.json()) as { id: string };
  await typedEnv.DB.prepare(
    "INSERT INTO payments (id, business_id, stripe_session_id, stripe_payment_intent, amount, currency, status, created_at) VALUES (?, ?, ?, NULL, 2900, 'gbp', 'confirmed', ?)",
  )
    .bind(crypto.randomUUID(), business.id, `cs_test_${crypto.randomUUID()}`, new Date().toISOString())
    .run();
}

async function createConsultation(token: string, title = "Security consultation"): Promise<string> {
  const now = Date.now();
  const response = await SELF.fetch(`${API}/api/consultations`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      consultation_type: "proposed_policy",
      title,
      opens_at: new Date(now - 60_000).toISOString(),
      closes_at: new Date(now + 86_400_000).toISOString(),
    }),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function createPolicy(token: string): Promise<string> {
  const response = await SELF.fetch(`${API}/api/policies`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ policy_type: "proposed" }),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

function auth(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

beforeEach(async () => {
  await typedEnv.DB.batch([
    typedEnv.DB.prepare("DELETE FROM review_reminders"),
    typedEnv.DB.prepare("DELETE FROM policies"),
    typedEnv.DB.prepare("DELETE FROM consultation_summaries"),
    typedEnv.DB.prepare("DELETE FROM consultation_submissions"),
    typedEnv.DB.prepare("DELETE FROM consultation_theme_outcomes"),
    typedEnv.DB.prepare("DELETE FROM consultations"),
    typedEnv.DB.prepare("DELETE FROM password_reset_tokens"),
    typedEnv.DB.prepare("DELETE FROM sessions"),
    typedEnv.DB.prepare("DELETE FROM payments"),
    typedEnv.DB.prepare("DELETE FROM businesses"),
    typedEnv.DB.prepare("DELETE FROM users"),
  ]);
});

describe("authentication bypass attempts", () => {
  it("rejects missing, malformed and unknown bearer tokens", async () => {
    const headers: Array<Record<string, string>> = [
      {},
      { Authorization: "" },
      { Authorization: "Bearer" },
      { Authorization: "Bearer " },
      { Authorization: "Basic dXNlcjpwYXNz" },
      { Authorization: "Bearer not-a-token" },
      { Authorization: `Bearer ${"a".repeat(64)}` },
      { Authorization: `Bearer ${"a".repeat(64)} extra` },
    ];
    for (const header of headers) {
      const response = await SELF.fetch(`${API}/api/business`, { headers: header });
      expect(response.status, JSON.stringify(header)).toBe(401);
    }
  });

  it("rejects SQL injection in the token without erroring", async () => {
    const response = await SELF.fetch(`${API}/api/business`, {
      headers: { Authorization: "Bearer ' OR 1=1 --" },
    });
    expect(response.status).toBe(401);
  });

  it("rejects expired sessions and sessions past the absolute cap", async () => {
    const token = await register("session-owner@example.co.uk");
    const row = await typedEnv.DB.prepare("SELECT id FROM sessions").first<{ id: string }>();

    await typedEnv.DB.prepare("UPDATE sessions SET expires_at = ? WHERE id = ?")
      .bind(new Date(Date.now() - 1000).toISOString(), row!.id)
      .run();
    expect((await SELF.fetch(`${API}/api/business`, { headers: auth(token) })).status).toBe(401);

    await typedEnv.DB.prepare("UPDATE sessions SET expires_at = ?, created_at = ? WHERE id = ?")
      .bind(
        new Date(Date.now() + 86_400_000).toISOString(),
        new Date(Date.now() - 31 * 86_400_000).toISOString(),
        row!.id,
      )
      .run();
    expect((await SELF.fetch(`${API}/api/business`, { headers: auth(token) })).status).toBe(401);
  });

  it("revokes the session on logout", async () => {
    const token = await register("logout-owner@example.co.uk");
    await seedBusiness(token, "Logout Café");
    expect((await SELF.fetch(`${API}/api/business`, { headers: auth(token) })).status).toBe(200);
    await SELF.fetch(`${API}/api/auth/logout`, { method: "POST", headers: auth(token) });
    expect((await SELF.fetch(`${API}/api/business`, { headers: auth(token) })).status).toBe(401);
  });
});

describe("IDOR across every business resource", () => {
  it("denies a second business access to consultations, summaries and policies", async () => {
    const victim = await register("victim@example.co.uk");
    await seedBusiness(victim, "Victim Café");
    const consultationId = await createConsultation(victim);
    const policyId = await createPolicy(victim);

    const attacker = await register("attacker@example.co.uk");
    await seedBusiness(attacker, "Attacker Bar");

    const attempts: Array<[string, RequestInit]> = [
      [`/api/consultations/${consultationId}`, { headers: auth(attacker) }],
      [`/api/consultations/${consultationId}`, { method: "PUT", headers: { "Content-Type": "application/json", ...auth(attacker) }, body: JSON.stringify({ title: "Hijacked" }) }],
      [`/api/consultations/${consultationId}/close`, { method: "POST", headers: auth(attacker) }],
      [`/api/consultations/${consultationId}/submissions`, { headers: auth(attacker) }],
      [`/api/consultations/${consultationId}/summary`, { headers: auth(attacker) }],
      [`/api/consultations/${consultationId}/summary/generate`, { method: "POST", headers: auth(attacker) }],
      [`/api/policies/${policyId}`, { headers: auth(attacker) }],
      [`/api/policies/${policyId}`, { method: "PUT", headers: { "Content-Type": "application/json", ...auth(attacker) }, body: JSON.stringify({ content: "# Hijacked" }) }],
      [`/api/policies/${policyId}/finalise`, { method: "POST", headers: auth(attacker) }],
      [`/api/policies/${policyId}/download`, { headers: auth(attacker) }],
      [`/api/policies/${policyId}/review`, { method: "POST", headers: { "Content-Type": "application/json", ...auth(attacker) }, body: JSON.stringify({}) }],
    ];
    for (const [path, init] of attempts) {
      const response = await SELF.fetch(`${API}${path}`, init);
      expect(response.status, `${init.method ?? "GET"} ${path}`).toBe(404);
    }

    // The attacker's own lists stay empty and the victim's data is unchanged.
    const list = await SELF.fetch(`${API}/api/consultations`, { headers: auth(attacker) });
    expect(((await list.json()) as { consultations: unknown[] }).consultations).toHaveLength(0);
    const victimDetail = await SELF.fetch(`${API}/api/consultations/${consultationId}`, {
      headers: auth(victim),
    });
    expect(await victimDetail.json()).toMatchObject({ title: "Security consultation", status: "open" });
  });
});

describe("injection and stored-XSS handling", () => {
  const SQLI = "'; DROP TABLE users; --";
  const XSS = "<script>alert('xss')</script><img src=x onerror=alert(1)>";

  it("rejects SQL injection in registration and login fields", async () => {
    const register = await SELF.fetch(`${API}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: SQLI, password: PASSWORD }),
    });
    expect(register.status).toBe(400);

    const login = await SELF.fetch(`${API}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: SQLI, password: SQLI }),
    });
    expect([400, 401]).toContain(login.status);

    const intact = await typedEnv.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
    expect(intact!.n).toBe(0);
  });

  it("stores hostile text without executing it and serves JSON", async () => {
    const token = await register("xss-owner@example.co.uk");
    await seedBusiness(token, "XSS Café");
    const consultationId = await createConsultation(token, `${XSS} ${SQLI}`);

    const response = await SELF.fetch(`${API}/api/consultations/${consultationId}`, {
      headers: auth(token),
    });
    expect(response.headers.get("Content-Type")).toContain("application/json");
    const body = (await response.json()) as { title: string };
    expect(body.title).toBe(`${XSS} ${SQLI}`);

    const table = await typedEnv.DB.prepare("SELECT COUNT(*) AS n FROM consultations").first<{ n: number }>();
    expect(table!.n).toBe(1);
  });

  it("returns 404 for injection-shaped resource identifiers", async () => {
    const token = await register("path-owner@example.co.uk");
    await seedBusiness(token, "Path Café");
    for (const id of ["' OR 1=1 --", "../../etc/passwd", "1 UNION SELECT * FROM users"]) {
      const response = await SELF.fetch(
        `${API}/api/consultations/${encodeURIComponent(id)}`,
        { headers: auth(token) },
      );
      expect(response.status).toBe(404);
    }
  });

  it("rejects oversized payloads", async () => {
    const token = await register("size-owner@example.co.uk");
    await seedBusiness(token, "Size Café");
    const response = await SELF.fetch(`${API}/api/business`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(token) },
      body: JSON.stringify({
        name: "Size Café",
        business_type: "cafe",
        workplace_location: "x".repeat(20_000),
        jurisdiction: "England",
        worker_count: 3,
      }),
    });
    expect(response.status).toBe(400);
  });
});

describe("consultation URL penetration tests", () => {
  it("does not resolve guessed or malformed consultation identifiers", async () => {
    const token = await register("pen-owner@example.co.uk");
    await seedBusiness(token, "Pen Café");
    await createConsultation(token);

    const guesses = [
      crypto.randomUUID(),
      "00000000-0000-0000-0000-000000000000",
      "not-a-uuid",
      "1",
    ];
    for (const id of guesses) {
      const response = await SELF.fetch(`${API}/api/consultations/${id}/public`);
      expect(response.status).toBe(404);
    }
  });

  it("exposes only consultation-facing fields publicly", async () => {
    const token = await register("public-owner@example.co.uk");
    await seedBusiness(token, "Public Café");
    const id = await createConsultation(token);

    const response = await SELF.fetch(`${API}/api/consultations/${id}/public`);
    const body = (await response.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual([
      "business_name",
      "closes_at",
      "description",
      "id",
      "opens_at",
      "status",
      "theme_outcomes",
      "title",
    ]);
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("public-owner@example.co.uk");
    expect(serialized).not.toContain("worker_count");
    expect(serialized).not.toContain("tipping_arrangements");
  });

  it("blocks submissions without a Turnstile token or when it is not configured", async () => {
    const token = await register("submit-owner@example.co.uk");
    await seedBusiness(token, "Submit Café");
    const id = await createConsultation(token);

    const noToken = await SELF.fetch(`${API}/api/consultations/${id}/submissions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ feedback_text: "My view on tips." }),
    });
    expect(noToken.status).toBe(400);

    const TURNSTILE_KEY_PROP = "TURNSTILE_SECRET_KEY";
  typedEnv[TURNSTILE_KEY_PROP] = undefined;
    const unconfigured = await SELF.fetch(`${API}/api/consultations/${id}/submissions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ feedback_text: "My view on tips.", turnstile_token: "x" }),
    });
    expect(unconfigured.status).toBe(503);
  });

  it("never returns raw feedback to the employer aggregate", async () => {
    const token = await register("raw-owner@example.co.uk");
    await seedBusiness(token, "Raw Café");
    const id = await createConsultation(token);
    const marker = "<script>document.title='pwned'</script> unique-marker-text";
    await typedEnv.DB.prepare(
      "INSERT INTO consultation_submissions (id, consultation_id, submission_hash, feedback_text, themes, created_at) VALUES (?, ?, ?, ?, NULL, ?)",
    )
      .bind(crypto.randomUUID(), id, crypto.randomUUID(), marker, new Date().toISOString())
      .run();

    const response = await SELF.fetch(`${API}/api/consultations/${id}/submissions`, {
      headers: auth(token),
    });
    const body = await response.text();
    expect(body).not.toContain("unique-marker-text");
    expect(body).not.toContain("<script>");
    expect(body).toContain('"total":1');
  });

  it("keeps CORS closed to untrusted origins", async () => {
    const response = await SELF.fetch(`${API}/api/health`, {
      headers: { Origin: "https://attacker.example" },
    });
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBeNull();
  });
});
