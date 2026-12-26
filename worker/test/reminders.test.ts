import { env, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listRemindersForPolicy } from "../src/lib/db";
import type { Env } from "../src/index";

const typedEnv = env as unknown as Env;
const API = "https://example.com";
const CRON_TOKEN = "test-cron-secret";
const EMAIL_KEY_PROP = "EMAIL_API_KEY";

interface Policy {
  id: string;
  version: number;
  status: string;
  content: string;
  next_review_date: string | null;
}

async function registerOwner(email = "reminder-owner@example.co.uk"): Promise<string> {
  const response = await SELF.fetch(`${API}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "reminder-password-123" }),
  });
  return ((await response.json()) as { token: string }).token;
}

async function seedBusiness(token: string): Promise<void> {
  const response = await SELF.fetch(`${API}/api/business`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      name: "Reminder Café",
      business_type: "cafe",
      workplace_location: "Oxford, England",
      jurisdiction: "England",
      worker_count: 6,
    }),
  });
  const business = (await response.json()) as { id: string };
  await typedEnv.DB.prepare(
    "INSERT INTO payments (id, business_id, stripe_session_id, stripe_payment_intent, amount, currency, status, created_at) VALUES (?, ?, ?, NULL, 2900, 'gbp', 'confirmed', ?)",
  )
    .bind(crypto.randomUUID(), business.id, `cs_test_${crypto.randomUUID()}`, new Date().toISOString())
    .run();
}

async function createDraft(token: string): Promise<Policy> {
  const response = await SELF.fetch(`${API}/api/policies`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ policy_type: "final" }),
  });
  return (await response.json()) as Policy;
}

async function finalise(token: string, id: string): Promise<Policy> {
  const response = await SELF.fetch(`${API}/api/policies/${id}/finalise`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.status).toBe(200);
  return (await response.json()) as Policy;
}

async function setupFinalPolicy(): Promise<{ token: string; policy: Policy }> {
  const token = await registerOwner();
  await seedBusiness(token);
  const draft = await createDraft(token);
  const policy = await finalise(token, draft.id);
  return { token, policy };
}

function mockEmail(ok: boolean, calls: string[] = []): void {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(url);
    if (url === "https://api.resend.com/emails") {
      return new Response(ok ? JSON.stringify({ id: "email_1" }) : "provider error", {
        status: ok ? 200 : 500,
        headers: { "Content-Type": "application/json" },
      });
    }
    throw new Error(`Unexpected outbound fetch in test: ${url}`);
  });
}

function runCron(secret: string = CRON_TOKEN): Promise<Response> {
  return SELF.fetch(`${API}/api/cron/reminders`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}` },
  });
}

beforeEach(async () => {
  typedEnv[EMAIL_KEY_PROP] = undefined;
  typedEnv.EMAIL_FROM = undefined;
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

describe("review date and reminder scheduling", () => {
  it("schedules advance and due reminders from the policy review date", async () => {
    const { policy } = await setupFinalPolicy();
    const reminders = await listRemindersForPolicy(typedEnv.DB, policy.id);
    expect(reminders).toHaveLength(2);

    const advance = reminders.find((reminder) => reminder.reminder_type === "advance")!;
    const due = reminders.find((reminder) => reminder.reminder_type === "due")!;
    expect(due.scheduled_at).toBe(policy.next_review_date);
    expect(Date.parse(due.scheduled_at) - Date.parse(advance.scheduled_at)).toBe(
      30 * 24 * 60 * 60 * 1000,
    );
    expect(reminders.every((reminder) => reminder.status === "scheduled")).toBe(true);
  });

  it("protects the cron endpoint with the cron secret", async () => {
    expect((await runCron("wrong-secret")).status).toBe(401);
    expect((await SELF.fetch(`${API}/api/cron/reminders`, { method: "POST" })).status).toBe(401);
    expect((await runCron()).status).toBe(200);
  });
});

describe("reminder delivery", () => {
  async function makeDue(policyId: string): Promise<void> {
    await typedEnv.DB.prepare(
      "UPDATE review_reminders SET scheduled_at = ? WHERE policy_id = ? AND reminder_type = 'due'",
    )
      .bind(new Date(Date.now() - 1000).toISOString(), policyId)
      .run();
  }

  it("sends due reminders once and marks them sent", async () => {
    const { policy } = await setupFinalPolicy();
    await makeDue(policy.id);
    typedEnv[EMAIL_KEY_PROP] = "re_test_key";
    typedEnv.EMAIL_FROM = "reminders@example.co.uk";
    const calls: string[] = [];
    mockEmail(true, calls);

    const first = await runCron();
    expect(await first.json()).toMatchObject({ due: 1, sent: 1, failed: 0, skipped: 0 });
    expect(calls).toHaveLength(1);

    const second = await runCron();
    expect(await second.json()).toMatchObject({ due: 0, sent: 0 });
    expect(calls).toHaveLength(1);

    const reminders = await listRemindersForPolicy(typedEnv.DB, policy.id);
    const due = reminders.find((reminder) => reminder.reminder_type === "due")!;
    expect(due.status).toBe("sent");
    expect(due.sent_at).toBeTruthy();
  });

  it("does not send the advance reminder before it is due", async () => {
    await setupFinalPolicy();
    typedEnv[EMAIL_KEY_PROP] = "re_test_key";
    typedEnv.EMAIL_FROM = "reminders@example.co.uk";
    const calls: string[] = [];
    mockEmail(true, calls);

    const response = await runCron();
    expect(await response.json()).toMatchObject({ due: 0 });
    expect(calls).toHaveLength(0);
  });

  it("marks a reminder failed when the provider rejects it", async () => {
    const { policy } = await setupFinalPolicy();
    await makeDue(policy.id);
    typedEnv[EMAIL_KEY_PROP] = "re_test_key";
    typedEnv.EMAIL_FROM = "reminders@example.co.uk";
    mockEmail(false);

    const response = await runCron();
    expect(await response.json()).toMatchObject({ due: 1, sent: 0, failed: 1 });
    const reminders = await listRemindersForPolicy(typedEnv.DB, policy.id);
    expect(reminders.find((reminder) => reminder.reminder_type === "due")!.status).toBe("failed");
  });

  it("keeps reminders scheduled when email is not configured", async () => {
    const { policy } = await setupFinalPolicy();
    await makeDue(policy.id);
    const calls: string[] = [];
    mockEmail(true, calls);

    const response = await runCron();
    expect(await response.json()).toMatchObject({ due: 1, skipped: 1 });
    expect(calls).toHaveLength(0);
    const reminders = await listRemindersForPolicy(typedEnv.DB, policy.id);
    expect(reminders.find((reminder) => reminder.reminder_type === "due")!.status).toBe("scheduled");
  });
});

describe("recording a completed review", () => {
  it("creates the next draft version and clears unsent reminders", async () => {
    const { token, policy } = await setupFinalPolicy();

    const response = await SELF.fetch(`${API}/api/policies/${policy.id}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ note: "Reviewed with staff; arrangements unchanged." }),
    });
    expect(response.status).toBe(201);
    const reviewed = (await response.json()) as Policy;
    expect(reviewed.version).toBe(policy.version + 1);
    expect(reviewed.status).toBe("draft");
    expect(reviewed.content).toContain("## Review record");
    expect(reviewed.content).toContain("Reviewed with staff; arrangements unchanged.");

    expect(await listRemindersForPolicy(typedEnv.DB, policy.id)).toHaveLength(0);
    expect(await listRemindersForPolicy(typedEnv.DB, reviewed.id)).toHaveLength(0);

    const refinalised = await finalise(token, reviewed.id);
    expect(Date.parse(refinalised.next_review_date!)).toBeGreaterThan(
      Date.parse(policy.next_review_date!),
    );
    expect(await listRemindersForPolicy(typedEnv.DB, reviewed.id)).toHaveLength(2);
  });

  it("rejects reviews of drafts and policies of another business", async () => {
    const token = await registerOwner("draft-owner@example.co.uk");
    await seedBusiness(token);
    const draft = await createDraft(token);
    const early = await SELF.fetch(`${API}/api/policies/${draft.id}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({}),
    });
    expect(early.status).toBe(409);

    const { policy } = await setupFinalPolicy();
    const otherToken = await registerOwner("other-reminder@example.co.uk");
    await seedBusiness(otherToken);
    const foreign = await SELF.fetch(`${API}/api/policies/${policy.id}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${otherToken}` },
      body: JSON.stringify({}),
    });
    expect(foreign.status).toBe(404);
  });

  it("validates the review note", async () => {
    const { token, policy } = await setupFinalPolicy();
    const response = await SELF.fetch(`${API}/api/policies/${policy.id}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ note: "x".repeat(2001) }),
    });
    expect(response.status).toBe(400);
  });
});
