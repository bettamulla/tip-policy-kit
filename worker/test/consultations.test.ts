import { env, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimits } from "../src/middleware/rateLimit";
import type { Env } from "../src/index";

const typedEnv = env as unknown as Env;
const API = "https://example.com";
const TURNSTILE_SECRET = "1x0000000000000000000000000000000AA";

interface Consultation {
  id: string;
  title: string;
  status: string;
  submission_count?: number;
}

function jsonInit(method: string, body: unknown, token?: string): RequestInit {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return { method, headers, body: JSON.stringify(body) };
}

async function registerOwner(email = "owner@example.co.uk"): Promise<string> {
  const response = await SELF.fetch(
    `${API}/api/auth/register`,
    jsonInit("POST", { email, password: "consult-password-123" }),
  );
  const { token } = (await response.json()) as { token: string };
  return token;
}

async function seedBusiness(token: string): Promise<void> {
  const response = await SELF.fetch(
    `${API}/api/business`,
    jsonInit(
      "PUT",
      {
        name: "The Test Café",
        business_type: "cafe",
        workplace_location: "Manchester, England",
        jurisdiction: "England",
        worker_count: 8,
      },
      token,
    ),
  );
  expect(response.status).toBe(200);
  const business = (await response.json()) as { id: string };
  await typedEnv.DB.prepare(
    "INSERT INTO payments (id, business_id, stripe_session_id, stripe_payment_intent, amount, currency, status, created_at) VALUES (?, ?, ?, NULL, 2900, 'gbp', 'confirmed', ?)",
  )
    .bind(crypto.randomUUID(), business.id, `cs_test_${crypto.randomUUID()}`, new Date().toISOString())
    .run();
}

async function createConsultation(
  token: string,
  overrides: Record<string, unknown> = {},
): Promise<Consultation> {
  const now = Date.now();
  const response = await SELF.fetch(
    `${API}/api/consultations`,
    jsonInit(
      "POST",
      {
        consultation_type: "proposed_policy",
        title: "Proposed tipping policy consultation",
        description: "Share your views on the proposed distribution.",
        opens_at: new Date(now - 60_000).toISOString(),
        closes_at: new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString(),
        representative_involved: false,
        ...overrides,
      },
      token,
    ),
  );
  expect(response.status).toBe(201);
  return (await response.json()) as Consultation;
}

/**
 * SELF dispatches the Worker in this isolate, so stubbing the global fetch
 * intercepts the Worker's Turnstile siteverify call.
 */
function mockTurnstile(success: boolean): void {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
      return new Response(JSON.stringify({ success }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    throw new Error(`Unexpected outbound fetch in test: ${url}`);
  });
}

async function submit(
  consultationId: string,
  overrides: Record<string, unknown> = {},
  ip = "198.51.100.10",
): Promise<Response> {
  return SELF.fetch(`${API}/api/consultations/${consultationId}/submissions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": ip },
    body: JSON.stringify({
      feedback_text: "Please share card tips equally among all staff.",
      turnstile_token: "test-token",
      respondent_token: crypto.randomUUID(),
      ...overrides,
    }),
  });
}

async function submissionCount(): Promise<number> {
  const row = await typedEnv.DB.prepare(
    "SELECT COUNT(*) AS n FROM consultation_submissions",
  ).first<{ n: number }>();
  return row!.n;
}

beforeEach(async () => {
  resetRateLimits();
  const TURNSTILE_KEY_PROP = "TURNSTILE_SECRET_KEY";
  typedEnv[TURNSTILE_KEY_PROP] = TURNSTILE_SECRET;
  await typedEnv.DB.batch([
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("consultation management", () => {
  it("requires authentication and a business profile", async () => {
    expect((await SELF.fetch(`${API}/api/consultations`)).status).toBe(401);
    const token = await registerOwner();
    const response = await SELF.fetch(`${API}/api/consultations`, jsonInit("POST", {}, token));
    expect(response.status).toBe(400);
    expect((await response.json()) as { code: string }).toMatchObject({ code: "BUSINESS_REQUIRED" });
  });

  it("creates, lists and reads a consultation for its owner", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const created = await createConsultation(token);
    expect(created.status).toBe("open");

    const list = await SELF.fetch(`${API}/api/consultations`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const listed = (await list.json()) as { consultations: Consultation[] };
    expect(listed.consultations).toHaveLength(1);
    expect(listed.consultations[0]).toMatchObject({ id: created.id, submission_count: 0 });

    const detail = await SELF.fetch(`${API}/api/consultations/${created.id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(detail.status).toBe(200);
    expect(await detail.json()).toMatchObject({ id: created.id, submission_count: 0 });
  });

  it("snapshots the cohort and invite evidence, and stamps closed_at on close", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const consultation = await createConsultation(token, {
      invite_method: "Staff meeting and noticeboard",
      notified_at: "2026-12-01",
    });
    expect(consultation).toMatchObject({
      eligible_worker_count: 8,
      invite_method: "Staff meeting and noticeboard",
    });
    expect((consultation as unknown as Record<string, unknown>).notified_at).toBe(
      "2026-12-01T00:00:00.000Z",
    );
    expect((consultation as unknown as Record<string, unknown>).closed_at).toBeNull();

    const bad = await SELF.fetch(
      `${API}/api/consultations`,
      jsonInit(
        "POST",
        {
          consultation_type: "proposed_policy",
          title: "Bad invite",
          opens_at: new Date(Date.now() - 1000).toISOString(),
          closes_at: new Date(Date.now() + 86_400_000).toISOString(),
          invite_method: "x".repeat(201),
        },
        token,
      ),
    );
    expect(bad.status).toBe(400);

    await SELF.fetch(`${API}/api/consultations/${consultation.id}/close`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const detail = await SELF.fetch(`${API}/api/consultations/${consultation.id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = (await detail.json()) as Record<string, unknown>;
    expect(body.closed_at).toBeTruthy();
    expect(body.response_rate).toBe(0);
  });

  it("records representative details and validates them", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const consultation = await createConsultation(token, {
      representative_involved: true,
      representative_name: "Sam Lee",
      representative_role: "Staff representative",
      representative_involved_at: "2026-11-20",
    });
    expect(consultation).toMatchObject({
      representative_involved: 1,
      representative_name: "Sam Lee",
      representative_role: "Staff representative",
    });
    expect((consultation as unknown as Record<string, unknown>).representative_involved_at).toBe(
      "2026-11-20T00:00:00.000Z",
    );

    const detail = await SELF.fetch(`${API}/api/consultations/${consultation.id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(await detail.json()).toMatchObject({ representative_name: "Sam Lee" });

    const base = {
      consultation_type: "proposed_policy",
      title: "Bad representative payload",
      opens_at: new Date(Date.now() - 1000).toISOString(),
      closes_at: new Date(Date.now() + 86_400_000).toISOString(),
    };
    const badDate = await SELF.fetch(
      `${API}/api/consultations`,
      jsonInit("POST", { ...base, representative_involved_at: "not-a-date" }, token),
    );
    expect(badDate.status).toBe(400);
    const badName = await SELF.fetch(
      `${API}/api/consultations`,
      jsonInit("POST", { ...base, representative_name: "x".repeat(201) }, token),
    );
    expect(badName.status).toBe(400);
  });

  it("rejects invalid payloads", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const base = {
      consultation_type: "proposed_policy",
      title: "Valid title",
      opens_at: new Date(Date.now() - 1000).toISOString(),
      closes_at: new Date(Date.now() + 86_400_000).toISOString(),
    };
    const bad = [
      { ...base, consultation_type: "nonsense" },
      { ...base, title: "" },
      { ...base, closes_at: base.opens_at },
      { ...base, opens_at: "not-a-date" },
      { ...base, representative_involved: "yes" },
    ];
    for (const payload of bad) {
      const response = await SELF.fetch(`${API}/api/consultations`, jsonInit("POST", payload, token));
      expect(response.status).toBe(400);
    }
  });

  it("prevents cross-business access (IDOR)", async () => {
    const ownerToken = await registerOwner("owner-a@example.co.uk");
    await seedBusiness(ownerToken);
    const consultation = await createConsultation(ownerToken);

    const otherToken = await registerOwner("owner-b@example.co.uk");
    const otherPut = await SELF.fetch(
      `${API}/api/business`,
      jsonInit(
        "PUT",
        {
          name: "Other Salon",
          business_type: "hair_salon",
          workplace_location: "Glasgow, Scotland",
          jurisdiction: "Scotland",
          worker_count: 3,
        },
        otherToken,
      ),
    );
    const otherBusiness = (await otherPut.json()) as { id: string };
    await typedEnv.DB.prepare(
      "INSERT INTO payments (id, business_id, stripe_session_id, stripe_payment_intent, amount, currency, status, created_at) VALUES (?, ?, ?, NULL, 2900, 'gbp', 'confirmed', ?)",
    )
      .bind(crypto.randomUUID(), otherBusiness.id, `cs_test_${crypto.randomUUID()}`, new Date().toISOString())
      .run();

    const get = await SELF.fetch(`${API}/api/consultations/${consultation.id}`, {
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    expect(get.status).toBe(404);

    const put = await SELF.fetch(
      `${API}/api/consultations/${consultation.id}`,
      jsonInit("PUT", { title: "Hijacked" }, otherToken),
    );
    expect(put.status).toBe(404);

    const close = await SELF.fetch(`${API}/api/consultations/${consultation.id}/close`, {
      method: "POST",
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    expect(close.status).toBe(404);
  });

  it("updates and closes a consultation", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const consultation = await createConsultation(token);

    const update = await SELF.fetch(
      `${API}/api/consultations/${consultation.id}`,
      jsonInit("PUT", { title: "Revised title", representative_involved: true }, token),
    );
    expect(update.status).toBe(200);
    expect(await update.json()).toMatchObject({ title: "Revised title", representative_involved: 1 });

    const close = await SELF.fetch(`${API}/api/consultations/${consultation.id}/close`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(close.status).toBe(200);

    const secondClose = await SELF.fetch(`${API}/api/consultations/${consultation.id}/close`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(secondClose.status).toBe(409);

    const edit = await SELF.fetch(
      `${API}/api/consultations/${consultation.id}`,
      jsonInit("PUT", { title: "Too late" }, token),
    );
    expect(edit.status).toBe(409);
  });
});

describe("public consultation and submissions", () => {
  it("serves public consultation info without internal business fields", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const consultation = await createConsultation(token);

    const response = await SELF.fetch(`${API}/api/consultations/${consultation.id}/public`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ id: consultation.id, business_name: "The Test Café", status: "open" });
    expect(body).not.toHaveProperty("business_id");
  });

  it("accepts a Turnstile-verified submission and blocks duplicates from the same browser token", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const consultation = await createConsultation(token);

    mockTurnstile(true);
    const first = await submit(consultation.id, { respondent_token: "worker-browser-token-1" });
    expect(first.status).toBe(201);
    expect(await submissionCount()).toBe(1);

    const duplicate = await submit(consultation.id, { respondent_token: "worker-browser-token-1" });
    expect(duplicate.status).toBe(409);
    expect((await duplicate.json()) as { code: string }).toMatchObject({
      code: "DUPLICATE_SUBMISSION",
    });
    expect(await submissionCount()).toBe(1);

    // A different worker on the same shared Wi-Fi (same IP, own browser) still counts.
    const otherWorker = await submit(consultation.id, { respondent_token: "worker-browser-token-2" });
    expect(otherWorker.status).toBe(201);
    expect(await submissionCount()).toBe(2);
  });

  it("rejects submissions that fail Turnstile or lack a token", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const consultation = await createConsultation(token);

    mockTurnstile(false);
    const failed = await submit(consultation.id);
    expect(failed.status).toBe(400);
    expect(await submissionCount()).toBe(0);

    const missing = await submit(consultation.id, { turnstile_token: "" });
    expect(missing.status).toBe(400);
    expect(await submissionCount()).toBe(0);
  });

  it("fails closed when Turnstile is not configured", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const consultation = await createConsultation(token);

    const TURNSTILE_KEY_PROP = "TURNSTILE_SECRET_KEY";
  typedEnv[TURNSTILE_KEY_PROP] = undefined;
    const response = await submit(consultation.id);
    expect(response.status).toBe(503);
    expect(await submissionCount()).toBe(0);
  });

  it("validates feedback text", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const consultation = await createConsultation(token);

    expect((await submit(consultation.id, { feedback_text: "   " })).status).toBe(400);
    expect((await submit(consultation.id, { feedback_text: "x".repeat(5001) })).status).toBe(400);
  });

  it("refuses submissions when closed or outside the window", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const consultation = await createConsultation(token);
    await SELF.fetch(`${API}/api/consultations/${consultation.id}/close`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    expect((await submit(consultation.id)).status).toBe(409);

    const future = await createConsultation(token, {
      title: "Not yet open",
      opens_at: new Date(Date.now() + 86_400_000).toISOString(),
      closes_at: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    });
    expect((await submit(future.id)).status).toBe(409);
  });

  it("rate limits submissions per consultation and IP after Turnstile passes", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const consultation = await createConsultation(token);

    mockTurnstile(true);
    let lastStatus = 0;
    for (let attempt = 0; attempt < 61; attempt += 1) {
      lastStatus = (await submit(consultation.id, {}, "192.0.2.44")).status;
      if (attempt < 60) expect(lastStatus, `attempt ${attempt}`).toBe(201);
    }
    expect(lastStatus).toBe(429);
  });

  it("returns only aggregate data to the employer", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const consultation = await createConsultation(token);
    mockTurnstile(true);
    await submit(consultation.id);

    expect(
      (await SELF.fetch(`${API}/api/consultations/${consultation.id}/submissions`)).status,
    ).toBe(401);

    const response = await SELF.fetch(`${API}/api/consultations/${consultation.id}/submissions`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ total: 1, k_min: 5, meets_disclosure_threshold: false });
    expect(JSON.stringify(body)).not.toContain("card tips");
  });
});
