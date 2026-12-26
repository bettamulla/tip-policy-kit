/**
 * End-to-end customer journey (Milestone 10) covering the whole product on
 * the real Worker and D1: purchase webhook, account recovery, onboarding,
 * consultation, submissions, summary publication, policy generation and
 * finalisation, reminder delivery and the three-year review.
 */
import { env, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hmacSha256Hex } from "../src/lib/stripe";
import { resetRateLimits } from "../src/middleware/rateLimit";
import type { Env } from "../src/index";

const typedEnv = env as unknown as Env;
const API = "https://example.com";
const EMAIL = "journey@example.co.uk";
const EMAIL_KEY_PROP = "EMAIL_API_KEY";
const TURNSTILE_KEY_PROP = "TURNSTILE_SECRET_KEY";
const PASSWORD = "journey-password-123";

interface Json {
  [key: string]: unknown;
}

async function post(path: string, body: unknown, token?: string, ip?: string): Promise<Response> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (ip) headers["CF-Connecting-IP"] = ip;
  return SELF.fetch(`${API}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
}

async function json(response: Response): Promise<Json> {
  return (await response.json()) as Json;
}

function auth(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

async function deliverPaidCheckout(): Promise<void> {
  const body = JSON.stringify({
    id: "evt_e2e",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_test_e2e",
        payment_intent: "pi_e2e",
        payment_status: "paid",
        amount_total: 2900,
        currency: "gbp",
        customer_details: { email: EMAIL, name: "Journey Café" },
      },
    },
  });
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = await hmacSha256Hex("whsec_test_tip_policy_kit", `${timestamp}.${body}`);
  const response = await SELF.fetch(`${API}/api/payments/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Stripe-Signature": `t=${timestamp},v1=${signature}` },
    body,
  });
  expect(response.status).toBe(200);
  expect(await json(response)).toMatchObject({ provisioned: true });
}

async function setPasswordThroughRecovery(): Promise<string> {
  const logs: string[] = [];
  const spy = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  });
  typedEnv.DEV_LOG_RESET_TOKENS = "true";
  try {
    const forgot = await post("/api/auth/forgot-password", { email: EMAIL });
    expect(forgot.status).toBe(202);
  } finally {
    spy.mockRestore();
    typedEnv.DEV_LOG_RESET_TOKENS = undefined;
  }
  const line = logs.find((entry) => entry.includes("[DEV ONLY] Password reset link token"));
  expect(line).toBeDefined();
  const resetToken = line!.split(": ").at(-1)!.trim();

  const reset = await post("/api/auth/reset-password", { token: resetToken, password: PASSWORD });
  expect(reset.status).toBe(204);
  return resetToken;
}

function mockTurnstile(): void {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url === "https://api.resend.com/emails") {
      return new Response(JSON.stringify({ id: "email_e2e" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    throw new Error(`Unexpected outbound fetch in E2E test: ${url}`);
  });
}

beforeEach(async () => {
  resetRateLimits();
  typedEnv[TURNSTILE_KEY_PROP] = "1x0000000000000000000000000000000AA";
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("complete customer journey", () => {
  it("runs purchase, recovery, consultation, summary, policy, reminders and review end to end", async () => {
    mockTurnstile();

    // 1. Purchase provisions the account and business.
    await deliverPaidCheckout();

    // 2. The customer sets a password through account recovery and logs in.
    await setPasswordThroughRecovery();
    const login = await post("/api/auth/login", { email: EMAIL, password: PASSWORD });
    expect(login.status).toBe(200);
    const token = (await json(login)).token as string;

    // 3. Onboarding replaces the placeholder profile.
    const profile = await SELF.fetch(`${API}/api/business`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(token) },
      body: JSON.stringify({
        name: "Journey Café",
        business_type: "cafe",
        workplace_location: "Brighton, England",
        jurisdiction: "England",
        worker_count: 12,
        tipping_arrangements: { card_tips: "Pooled monthly", distribution: "Paid with wages" },
      }),
    });
    expect(profile.status).toBe(200);

    // 4. The employer opens a consultation.
    const now = Date.now();
    const created = await post(
      "/api/consultations",
      {
        consultation_type: "proposed_policy",
        title: "2027 tipping policy consultation",
        opens_at: new Date(now - 60_000).toISOString(),
        closes_at: new Date(now + 86_400_000).toISOString(),
      },
      token,
    );
    expect(created.status).toBe(201);
    const consultationId = (await json(created)).id as string;

    // 5. Six workers respond through the public link.
    const views = [
      "I disagree with the split; the share is unfair.",
      "The distribution worries me, not fair.",
      "I prefer an equal share of the pool.",
      "Please share more equally; I support this.",
      "Happy with the split, thank you.",
      "Sharing is unclear; please explain the distribution.",
    ];
    for (const [index, feedback] of views.entries()) {
      resetRateLimits();
      const response = await post(
        `/api/consultations/${consultationId}/submissions`,
        { feedback_text: feedback, turnstile_token: "e2e-token", respondent_token: crypto.randomUUID() },
        undefined,
        `198.51.100.${10 + index}`,
      );
      expect(response.status, `submission ${index}`).toBe(201);
    }

    // 6. Close, summarise and publish.
    expect(
      (await SELF.fetch(`${API}/api/consultations/${consultationId}/close`, {
        method: "POST",
        headers: auth(token),
      })).status,
    ).toBe(200);

    const generated = await post(`/api/consultations/${consultationId}/summary/generate`, {}, token);
    expect(generated.status).toBe(201);
    const summary = await json(generated);
    expect(summary.summary_text).toContain("How tips are shared");
    expect(summary.summary_text).not.toContain("unfair");

    const published = await post(`/api/consultations/${consultationId}/summary/publish`, {}, token);
    expect(published.status).toBe(200);
    expect((await SELF.fetch(`${API}/api/consultations/${consultationId}/summary`)).status).toBe(200);

    // 7. A policy is generated from the published record, edited and finalised.
    const policyResponse = await post(
      "/api/policies",
      { policy_type: "final", consultation_id: consultationId },
      token,
    );
    expect(policyResponse.status).toBe(201);
    const policy = await json(policyResponse);
    expect(policy.content).toContain("How tips are shared");

    const edited = await SELF.fetch(`${API}/api/policies/${policy.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(token) },
      body: JSON.stringify({ content: `${policy.content}\n\nApproved by the owner.` }),
    });
    expect(edited.status).toBe(200);

    const finalisedResponse = await post(`/api/policies/${policy.id}/finalise`, {}, token);
    expect(finalisedResponse.status).toBe(200);
    const finalised = await json(finalisedResponse);
    expect(finalised.next_review_date).toBeTruthy();

    // 8. The due review reminder is delivered by the cron job.
typedEnv[EMAIL_KEY_PROP] = "re_test_key";
    typedEnv.EMAIL_FROM = "reminders@example.co.uk";
    await typedEnv.DB.prepare(
      "UPDATE review_reminders SET scheduled_at = ? WHERE policy_id = ? AND reminder_type = 'due'",
    )
      .bind(new Date(Date.now() - 1000).toISOString(), policy.id)
      .run();
    const cron = await post("/api/cron/reminders", {}, "test-cron-secret");
    const cronResult = await json(cron);
    expect(cronResult).toMatchObject({ due: 1, sent: 1, failed: 0 });

    // 9. The review creates the next version, and the document downloads.
    const review = await post(`/api/policies/${policy.id}/review`, { note: "Reviewed with staff." }, token);
    expect(review.status).toBe(201);
    const nextVersion = await json(review);
    expect(nextVersion.version).toBe(Number(policy.version) + 1);

    const download = await SELF.fetch(`${API}/api/policies/${policy.id}/download`, {
      headers: auth(token),
    });
    expect(download.status).toBe(200);
    expect(download.headers.get("Content-Type")).toBe("application/pdf");
  });
});
