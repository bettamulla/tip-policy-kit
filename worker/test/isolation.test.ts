/**
 * Cross-business isolation (T6): business B must not read or change any of
 * business A's data on any authenticated route, and A's records must remain
 * intact after B's attempts. Cron is secret-gated, not session-gated.
 */
import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Env } from "../src/index";

const typedEnv = env as unknown as Env;
const API = "https://example.com";

function auth(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

async function registerPaidOwner(
  email: string,
  name: string,
  sessionId: string,
): Promise<{ token: string; businessId: string }> {
  const register = await SELF.fetch(`${API}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "isolation-password-123" }),
  });
  expect(register.status).toBe(201);
  const { token } = (await register.json()) as { token: string };

  const put = await SELF.fetch(`${API}/api/business`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...auth(token) },
    body: JSON.stringify({
      name,
      business_type: "cafe",
      workplace_location: "Leeds, England",
      jurisdiction: "England",
      worker_count: 6,
    }),
  });
  expect(put.status).toBe(200);
  const business = (await put.json()) as { id: string };
  await typedEnv.DB.prepare(
    "INSERT INTO payments (id, business_id, stripe_session_id, stripe_payment_intent, amount, currency, status, created_at) VALUES (?, ?, ?, NULL, 2900, 'gbp', 'confirmed', ?)",
  )
    .bind(crypto.randomUUID(), business.id, sessionId, new Date().toISOString())
    .run();
  return { token, businessId: business.id };
}

async function seedResponses(consultationId: string, texts: string[]): Promise<void> {
  const now = new Date().toISOString();
  for (const text of texts) {
    await typedEnv.DB.prepare(
      "INSERT INTO consultation_submissions (id, consultation_id, submission_hash, feedback_text, themes, created_at) VALUES (?, ?, ?, ?, NULL, ?)",
    )
      .bind(crypto.randomUUID(), consultationId, crypto.randomUUID(), text, now)
      .run();
  }
}

beforeEach(async () => {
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

describe("cross-business isolation", () => {
  it("denies business B every route into business A's resources and leaves them intact", async () => {
    const a = await registerPaidOwner("owner-a@example.co.uk", "Alpha Café", "cs_A");
    const b = await registerPaidOwner("owner-b@example.co.uk", "Beta Bistro", "cs_B");

    const now = Date.now();
    const created = await SELF.fetch(`${API}/api/consultations`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...auth(a.token) },
      body: JSON.stringify({
        consultation_type: "proposed_policy",
        title: "Alpha consultation",
        opens_at: new Date(now - 60_000).toISOString(),
        closes_at: new Date(now + 86_400_000).toISOString(),
      }),
    });
    expect(created.status).toBe(201);
    const consultation = (await created.json()) as { id: string };

    await seedResponses(consultation.id, [
      "I disagree with how tips are split. The share is unfair.",
      "The distribution is not fair and I am worried.",
      "I prefer an equal share of the pooled tips.",
      "Please share them more equally; I support this.",
      "Happy with the split.",
    ]);
    const closed = await SELF.fetch(`${API}/api/consultations/${consultation.id}/close`, {
      method: "POST",
      headers: auth(a.token),
    });
    expect(closed.status).toBe(200);

    const generated = await SELF.fetch(
      `${API}/api/consultations/${consultation.id}/summary/generate`,
      { method: "POST", headers: auth(a.token) },
    );
    expect(generated.status).toBe(201);

    const outcome = await SELF.fetch(`${API}/api/consultations/${consultation.id}/summary/outcomes`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(a.token) },
      body: JSON.stringify({ theme: "distribution", response_text: "Alpha outcome text." }),
    });
    expect(outcome.status).toBe(200);

    const policyResponse = await SELF.fetch(`${API}/api/policies`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...auth(a.token) },
      body: JSON.stringify({ policy_type: "proposed" }),
    });
    expect(policyResponse.status).toBe(201);
    const policy = (await policyResponse.json()) as { id: string };

    const cid = consultation.id;
    const pid = policy.id;
    const attempts: Array<{ label: string; path: string; init: RequestInit }> = [
      { label: "GET consultation", path: `/api/consultations/${cid}`, init: { headers: auth(b.token) } },
      {
        label: "PUT consultation",
        path: `/api/consultations/${cid}`,
        init: {
          method: "PUT",
          headers: { "Content-Type": "application/json", ...auth(b.token) },
          body: JSON.stringify({ title: "Hijacked title" }),
        },
      },
      {
        label: "POST close",
        path: `/api/consultations/${cid}/close`,
        init: { method: "POST", headers: auth(b.token) },
      },
      { label: "GET submissions", path: `/api/consultations/${cid}/submissions`, init: { headers: auth(b.token) } },
      {
        label: "POST generate",
        path: `/api/consultations/${cid}/summary/generate`,
        init: { method: "POST", headers: auth(b.token) },
      },
      { label: "GET summary", path: `/api/consultations/${cid}/summary`, init: { headers: auth(b.token) } },
      {
        label: "PUT summary",
        path: `/api/consultations/${cid}/summary`,
        init: {
          method: "PUT",
          headers: { "Content-Type": "application/json", ...auth(b.token) },
          body: JSON.stringify({ summary_text: "Hijacked summary" }),
        },
      },
      {
        label: "POST publish summary",
        path: `/api/consultations/${cid}/summary/publish`,
        init: { method: "POST", headers: auth(b.token) },
      },
      { label: "GET summary download", path: `/api/consultations/${cid}/summary/download`, init: { headers: auth(b.token) } },
      { label: "GET outcomes", path: `/api/consultations/${cid}/summary/outcomes`, init: { headers: auth(b.token) } },
      {
        label: "PUT outcomes",
        path: `/api/consultations/${cid}/summary/outcomes`,
        init: {
          method: "PUT",
          headers: { "Content-Type": "application/json", ...auth(b.token) },
          body: JSON.stringify({ theme: "distribution", response_text: "Hijacked outcome" }),
        },
      },
      {
        label: "POST publish outcomes",
        path: `/api/consultations/${cid}/summary/outcomes/publish`,
        init: { method: "POST", headers: auth(b.token) },
      },
      {
        label: "POST policy from foreign consultation",
        path: `/api/policies`,
        init: {
          method: "POST",
          headers: { "Content-Type": "application/json", ...auth(b.token) },
          body: JSON.stringify({ policy_type: "revised", consultation_id: cid }),
        },
      },
      { label: "GET policy", path: `/api/policies/${pid}`, init: { headers: auth(b.token) } },
      {
        label: "PUT policy",
        path: `/api/policies/${pid}`,
        init: {
          method: "PUT",
          headers: { "Content-Type": "application/json", ...auth(b.token) },
          body: JSON.stringify({ content: "Hijacked policy" }),
        },
      },
      {
        label: "POST finalise",
        path: `/api/policies/${pid}/finalise`,
        init: { method: "POST", headers: auth(b.token) },
      },
      {
        label: "POST review",
        path: `/api/policies/${pid}/review`,
        init: {
          method: "POST",
          headers: { "Content-Type": "application/json", ...auth(b.token) },
          body: JSON.stringify({ note: "Hijacked review" }),
        },
      },
      { label: "GET policy download", path: `/api/policies/${pid}/download`, init: { headers: auth(b.token) } },
    ];

    for (const attempt of attempts) {
      const response = await SELF.fetch(`${API}${attempt.path}`, attempt.init);
      expect(response.status, attempt.label).toBe(404);
    }

    // Self-scoped routes return only B's own data.
    const exported = await SELF.fetch(`${API}/api/business/export`, { headers: auth(b.token) });
    expect(exported.status).toBe(200);
    const exportedText = await exported.text();
    expect(exportedText).not.toContain(cid);
    expect(exportedText).not.toContain("Alpha Café");
    expect(exportedText).not.toContain("Alpha outcome text.");

    const exportedPdf = await SELF.fetch(`${API}/api/business/export?format=pdf`, {
      headers: auth(b.token),
    });
    expect(exportedPdf.status).toBe(200);
    expect(await exportedPdf.text()).not.toContain("Alpha Cafe");

    const status = await SELF.fetch(`${API}/api/payments/status`, { headers: auth(b.token) });
    expect(status.status).toBe(200);
    const statusBody = (await status.json()) as Record<string, unknown>;
    expect(statusBody).toMatchObject({ status: "confirmed", amount: 2900 });
    expect(JSON.stringify(statusBody)).not.toContain("cs_A");
    expect(statusBody).not.toHaveProperty("stripe_session_id");

    // Anonymous and wrong-secret calls are rejected too.
    expect((await SELF.fetch(`${API}/api/consultations/${cid}`)).status).toBe(401);
    expect(
      (await SELF.fetch(`${API}/api/cron/maintenance`, { method: "POST", headers: auth(b.token) })).status,
    ).toBe(401);
    expect((await SELF.fetch(`${API}/api/cron/reminders`, { method: "POST" })).status).toBe(401);

    // A's records are intact after every attempt.
    const aDetail = await SELF.fetch(`${API}/api/consultations/${cid}`, { headers: auth(a.token) });
    expect(aDetail.status).toBe(200);
    expect(await aDetail.json()).toMatchObject({ title: "Alpha consultation" });

    const aOutcomes = await SELF.fetch(`${API}/api/consultations/${cid}/summary/outcomes`, {
      headers: auth(a.token),
    });
    expect((await aOutcomes.json()) as { theme_outcomes: Record<string, string> }).toMatchObject({
      theme_outcomes: { distribution: "Alpha outcome text." },
    });

    const aPolicy = await SELF.fetch(`${API}/api/policies/${pid}`, { headers: auth(a.token) });
    expect(aPolicy.status).toBe(200);
    expect(JSON.stringify(await aPolicy.json())).not.toContain("Hijacked");
  });
});
