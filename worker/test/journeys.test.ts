/**
 * End-to-end journeys (T5): register -> consult -> respond -> close ->
 * owner theme responses -> publish -> policy -> PDF/download, for a team
 * under the 5-response summary threshold and one over it.
 */
import { env, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimits } from "../src/middleware/rateLimit";
import type { Env } from "../src/index";

const typedEnv = env as unknown as Env;
const API = "https://example.com";
const TURNSTILE_SECRET = "1x0000000000000000000000000000000AA";

function auth(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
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

/** Registers, creates the business profile, and grants a confirmed payment. */
async function registerPaidOwner(email: string, workerCount: number): Promise<string> {
  const register = await SELF.fetch(`${API}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "journey-password-123" }),
  });
  expect(register.status).toBe(201);
  const { token } = (await register.json()) as { token: string };

  const put = await SELF.fetch(`${API}/api/business`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...auth(token) },
    body: JSON.stringify({
      name: "Journey Café",
      business_type: "cafe",
      workplace_location: "Leeds, England",
      jurisdiction: "England",
      worker_count: workerCount,
    }),
  });
  expect(put.status).toBe(200);
  const business = (await put.json()) as { id: string };
  await typedEnv.DB.prepare(
    "INSERT INTO payments (id, business_id, stripe_session_id, stripe_payment_intent, amount, currency, status, created_at) VALUES (?, ?, ?, NULL, 2900, 'gbp', 'confirmed', ?)",
  )
    .bind(crypto.randomUUID(), business.id, `cs_test_${crypto.randomUUID()}`, new Date().toISOString())
    .run();
  return token;
}

async function createConsultation(token: string): Promise<{ id: string }> {
  const now = Date.now();
  const response = await SELF.fetch(`${API}/api/consultations`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...auth(token) },
    body: JSON.stringify({
      consultation_type: "proposed_policy",
      title: "Journey consultation",
      description: "Views on the proposed tipping policy.",
      opens_at: new Date(now - 60_000).toISOString(),
      closes_at: new Date(now + 7 * 86_400_000).toISOString(),
      representative_involved: false,
    }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string };
}

/** One worker response; distinct browser token per worker, shared office IP. */
async function respond(consultationId: string, text: string): Promise<Response> {
  return SELF.fetch(`${API}/api/consultations/${consultationId}/submissions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.99" },
    body: JSON.stringify({
      feedback_text: text,
      turnstile_token: "test-token",
      respondent_token: crypto.randomUUID(),
    }),
  });
}

async function setOutcome(
  token: string,
  consultationId: string,
  theme: string,
  text: string,
): Promise<Response> {
  return SELF.fetch(`${API}/api/consultations/${consultationId}/summary/outcomes`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...auth(token) },
    body: JSON.stringify({ theme, response_text: text }),
  });
}

async function createPolicy(token: string, consultationId: string): Promise<Response> {
  return SELF.fetch(`${API}/api/policies`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...auth(token) },
    body: JSON.stringify({ policy_type: "revised", consultation_id: consultationId }),
  });
}

async function assertPdf(policyId: string, token: string): Promise<void> {
  const pdf = await SELF.fetch(`${API}/api/policies/${policyId}/download`, {
    headers: auth(token),
  });
  expect(pdf.status).toBe(200);
  expect(pdf.headers.get("Content-Type")).toContain("application/pdf");
  const bytes = new Uint8Array(await pdf.arrayBuffer());
  expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe("%PDF");
}

beforeEach(async () => {
  resetRateLimits();
  typedEnv.TURNSTILE_SECRET_KEY = TURNSTILE_SECRET;
  await typedEnv.DB.batch([
    typedEnv.DB.prepare("DELETE FROM consultation_theme_outcomes"),
    typedEnv.DB.prepare("DELETE FROM review_reminders"),
    typedEnv.DB.prepare("DELETE FROM policies"),
    typedEnv.DB.prepare("DELETE FROM consultation_summaries"),
    typedEnv.DB.prepare("DELETE FROM consultation_submissions"),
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

describe("end-to-end journeys", () => {
  it("team under 5: outcomes publish to staff without a summary, then policy and PDF", async () => {
    const token = await registerPaidOwner("small-team@example.co.uk", 4);
    const consultation = await createConsultation(token);

    mockTurnstile(true);
    for (const text of [
      "I disagree with how tips are split. The share is unfair.",
      "The distribution is not fair and I am worried.",
      "Please share them more equally; I support this.",
    ]) {
      expect((await respond(consultation.id, text)).status).toBe(201);
    }

    const closed = await SELF.fetch(`${API}/api/consultations/${consultation.id}/close`, {
      method: "POST",
      headers: auth(token),
    });
    expect(closed.status).toBe(200);

    const put = await setOutcome(
      token,
      consultation.id,
      "distribution",
      "Small team: we will keep the pool and review shares at the next rota meeting.",
    );
    expect(put.status).toBe(200);

    const beforePublish = (await (
      await SELF.fetch(`${API}/api/consultations/${consultation.id}/public`)
    ).json()) as { theme_outcomes: unknown[] };
    expect(beforePublish.theme_outcomes).toEqual([]);

    const publish = await SELF.fetch(
      `${API}/api/consultations/${consultation.id}/summary/outcomes/publish`,
      { method: "POST", headers: auth(token) },
    );
    expect(publish.status).toBe(200);

    const afterPublish = (await (
      await SELF.fetch(`${API}/api/consultations/${consultation.id}/public`)
    ).json()) as { theme_outcomes: Array<{ theme: string; response_text: string }> };
    expect(afterPublish.theme_outcomes).toMatchObject([
      { theme: "distribution", response_text: expect.stringContaining("rota meeting") },
    ]);

    const policyResponse = await createPolicy(token, consultation.id);
    expect(policyResponse.status).toBe(201);
    const policy = (await policyResponse.json()) as { id: string; content: string };
    expect(policy.content).toContain("responses received: 3");
    expect(policy.content).toContain("75% response rate");
    expect(policy.content).toContain("rota meeting");

    const md = await SELF.fetch(`${API}/api/policies/${policy.id}/download?format=md`, {
      headers: auth(token),
    });
    expect(md.status).toBe(200);
    expect(await md.text()).toContain("rota meeting");
    await assertPdf(policy.id, token);
  });

  it("team over 5: summary, outcomes, publish, policy and PDF", async () => {
    const token = await registerPaidOwner("large-team@example.co.uk", 8);
    const consultation = await createConsultation(token);

    mockTurnstile(true);
    for (const text of [
      "I disagree with how tips are split. The share for kitchen staff is unfair.",
      "The distribution is not fair and I am worried about the split.",
      "I prefer an equal share of the pooled tips.",
      "Please share the tips more equally; I support this proposal.",
      "Happy with the split, thank you for asking.",
      "Kitchen staff should be included too.",
    ]) {
      expect((await respond(consultation.id, text)).status).toBe(201);
    }

    const closed = await SELF.fetch(`${API}/api/consultations/${consultation.id}/close`, {
      method: "POST",
      headers: auth(token),
    });
    expect(closed.status).toBe(200);

    const generated = await SELF.fetch(
      `${API}/api/consultations/${consultation.id}/summary/generate`,
      { method: "POST", headers: auth(token) },
    );
    expect(generated.status).toBe(201);

    const put = await setOutcome(
      token,
      consultation.id,
      "distribution",
      "We will keep the pool but weight shares by hours worked.",
    );
    expect(put.status).toBe(200);

    const published = await SELF.fetch(
      `${API}/api/consultations/${consultation.id}/summary/publish`,
      { method: "POST", headers: auth(token) },
    );
    expect(published.status).toBe(200);

    const anonSummary = (await (
      await SELF.fetch(`${API}/api/consultations/${consultation.id}/summary`)
    ).json()) as { theme_outcomes: Record<string, string> };
    expect(anonSummary.theme_outcomes).toMatchObject({
      distribution: "We will keep the pool but weight shares by hours worked.",
    });

    const policyResponse = await createPolicy(token, consultation.id);
    expect(policyResponse.status).toBe(201);
    const policy = (await policyResponse.json()) as { id: string; content: string };
    expect(policy.content).toContain("responses received: 6");
    expect(policy.content).toContain("75% response rate");
    expect(policy.content).toContain("weight shares by hours worked");

    const md = await SELF.fetch(`${API}/api/policies/${policy.id}/download?format=md`, {
      headers: auth(token),
    });
    expect(md.status).toBe(200);
    expect(await md.text()).toContain("weight shares by hours worked");
    await assertPdf(policy.id, token);
  });
});
