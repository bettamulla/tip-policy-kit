import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { resolveRetentionDays } from "../src/lib/retention";
import type { Env } from "../src/index";

const typedEnv = env as unknown as Env;
const API = "https://example.com";
const CRON_TOKEN = "test-cron-secret";

const DAY = 24 * 60 * 60 * 1000;

async function registerWithBusiness(): Promise<string> {
  const register = await SELF.fetch(`${API}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "lifecycle@example.co.uk", password: "lifecycle-password-123" }),
  });
  const { token } = (await register.json()) as { token: string };
  const businessResponse = await SELF.fetch(`${API}/api/business`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      name: "Lifecycle Café",
      business_type: "cafe",
      workplace_location: "Derby, England",
      jurisdiction: "England",
      worker_count: 5,
    }),
  });
  const business = (await businessResponse.json()) as { id: string };
  await typedEnv.DB.prepare(
    "INSERT INTO payments (id, business_id, stripe_session_id, stripe_payment_intent, amount, currency, status, created_at) VALUES (?, ?, ?, NULL, 2900, 'gbp', 'confirmed', ?)",
  )
    .bind(crypto.randomUUID(), business.id, `cs_test_${crypto.randomUUID()}`, new Date().toISOString())
    .run();
  return token;
}

async function insertSubmission(consultationId: string, daysAgo: number, marker: string): Promise<void> {
  await typedEnv.DB.prepare(
    "INSERT INTO consultation_submissions (id, consultation_id, submission_hash, feedback_text, themes, created_at) VALUES (?, ?, ?, ?, NULL, ?)",
  )
    .bind(
      crypto.randomUUID(),
      consultationId,
      crypto.randomUUID(),
      marker,
      new Date(Date.now() - daysAgo * DAY).toISOString(),
    )
    .run();
}

async function createConsultation(token: string): Promise<string> {
  const now = Date.now();
  const response = await SELF.fetch(`${API}/api/consultations`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      consultation_type: "proposed_policy",
      title: "Lifecycle consultation",
      opens_at: new Date(now - 60_000).toISOString(),
      closes_at: new Date(now + DAY).toISOString(),
    }),
  });
  return ((await response.json()) as { id: string }).id;
}

function runMaintenance(secret = CRON_TOKEN): Promise<Response> {
  return SELF.fetch(`${API}/api/cron/maintenance`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}` },
  });
}

beforeEach(async () => {
  typedEnv.CONSULTATION_RETENTION_DAYS = undefined;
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

describe("retention and housekeeping", () => {
  it("deletes feedback older than three years and keeps recent feedback", async () => {
    const token = await registerWithBusiness();
    const consultationId = await createConsultation(token);
    await insertSubmission(consultationId, 4 * 365, "old marker");
    await insertSubmission(consultationId, 10, "recent marker");

    expect((await runMaintenance("wrong")).status).toBe(401);
    const response = await runMaintenance();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ retentionDays: 1095, submissionsDeleted: 1 });

    const { results } = await typedEnv.DB.prepare(
      "SELECT feedback_text FROM consultation_submissions",
    ).all<{ feedback_text: string }>();
    expect(results.map((row) => row.feedback_text)).toEqual(["recent marker"]);
  });

  it("honours CONSULTATION_RETENTION_DAYS within safe bounds", async () => {
    const token = await registerWithBusiness();
    const consultationId = await createConsultation(token);
    await insertSubmission(consultationId, 400, "marker 400");
    await insertSubmission(consultationId, 300, "marker 300");

    typedEnv.CONSULTATION_RETENTION_DAYS = "365";
    const response = await runMaintenance();
    expect(await response.json()).toMatchObject({ retentionDays: 365, submissionsDeleted: 1 });

    expect(resolveRetentionDays(undefined)).toBe(1095);
    expect(resolveRetentionDays("nonsense")).toBe(1095);
    expect(resolveRetentionDays("5")).toBe(1095);
    expect(resolveRetentionDays("99999")).toBe(1095);
    expect(resolveRetentionDays("730")).toBe(730);
  });

  it("removes expired sessions and password reset tokens", async () => {
    const token = await registerWithBusiness();
    const session = await typedEnv.DB.prepare("SELECT id FROM sessions").first<{ id: string }>();
    await typedEnv.DB.prepare("UPDATE sessions SET expires_at = ? WHERE id = ?")
      .bind(new Date(Date.now() - DAY).toISOString(), session!.id)
      .run();
    await typedEnv.DB.prepare(
      "INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, consumed_at, created_at) SELECT ?, id, 'expiredhash', ?, NULL, ? FROM users LIMIT 1",
    )
      .bind(
        crypto.randomUUID(),
        new Date(Date.now() - DAY).toISOString(),
        new Date(Date.now() - 2 * DAY).toISOString(),
      )
      .run();

    const response = await runMaintenance();
    const body = (await response.json()) as { sessionsDeleted: number; resetTokensDeleted: number };
    expect(body.sessionsDeleted).toBe(1);
    expect(body.resetTokensDeleted).toBe(1);

    // The expired session no longer works, but a fresh login does.
    expect((await SELF.fetch(`${API}/api/business`, { headers: { Authorization: `Bearer ${token}` } })).status).toBe(401);
    const login = await SELF.fetch(`${API}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "lifecycle@example.co.uk", password: "lifecycle-password-123" }),
    });
    const fresh = (await login.json()) as { token: string };
    expect((await SELF.fetch(`${API}/api/business`, { headers: { Authorization: `Bearer ${fresh.token}` } })).status).toBe(200);
  });
});

describe("business data export", () => {
  it("requires authentication", async () => {
    expect((await SELF.fetch(`${API}/api/business/export`)).status).toBe(401);
  });

  it("exports the customer's records without raw worker responses", async () => {
    const token = await registerWithBusiness();
    const consultationId = await createConsultation(token);
    await insertSubmission(consultationId, 0, "secret worker words");

    const response = await SELF.fetch(`${API}/api/business/export`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("application/json");
    expect(response.headers.get("Content-Disposition")).toContain("attachment");

    const body = (await response.json()) as Record<string, unknown>;
    expect(body.business).toMatchObject({ name: "Lifecycle Café" });
    expect(body.account).toMatchObject({ email: "lifecycle@example.co.uk" });
    expect(Array.isArray(body.consultations)).toBe(true);
    expect((body.consultations as unknown[]).length).toBe(1);
    expect(body.note).toMatch(/Individual worker consultation responses are not included/);
    expect(JSON.stringify(body)).not.toContain("secret worker words");
  });

  it("exports a readable PDF report and rejects unknown formats", async () => {
    const token = await registerWithBusiness();
    const consultationId = await createConsultation(token);
    await insertSubmission(consultationId, 0, "secret worker words");

    const pdf = await SELF.fetch(`${API}/api/business/export?format=pdf`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("Content-Type")).toContain("application/pdf");
    expect(pdf.headers.get("Content-Disposition")).toContain("attachment");
    const text = await pdf.text();
    expect(text.startsWith("%PDF")).toBe(true);
    expect(text).toContain("Lifecycle Cafe");
    expect(text).not.toContain("secret worker words");

    const bad = await SELF.fetch(`${API}/api/business/export?format=docx`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(bad.status).toBe(400);
  });

  it("returns 404 without a business profile", async () => {
    const register = await SELF.fetch(`${API}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "no-business@example.co.uk", password: "lifecycle-password-123" }),
    });
    const { token } = (await register.json()) as { token: string };
    expect(
      (await SELF.fetch(`${API}/api/business/export`, { headers: { Authorization: `Bearer ${token}` } })).status,
    ).toBe(404);
  });
});
