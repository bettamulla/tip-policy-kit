import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { sha256Hex } from "../src/lib/crypto";
import { hmacSha256Hex } from "../src/lib/stripe";
import type { Env } from "../src/index";

const typedEnv = env as unknown as Env;
const API = "https://example.com";
const WEBHOOK = `${API}/api/payments/webhook`;
const SECRET = "whsec_test_tip_policy_kit";

interface SessionOverrides {
  id?: string;
  type?: string;
  paymentStatus?: string;
  email?: string | null;
  name?: string | null;
}

function eventBody(overrides: SessionOverrides = {}): string {
  return JSON.stringify({
    id: `evt_${crypto.randomUUID().replaceAll("-", "")}`,
    type: overrides.type ?? "checkout.session.completed",
    data: {
      object: {
        id: overrides.id ?? "cs_test_123",
        payment_intent: "pi_test_123",
        payment_status: overrides.paymentStatus ?? "paid",
        amount_total: 2900,
        currency: "gbp",
        customer_details: {
          email: overrides.email === undefined ? "paying@example.co.uk" : overrides.email,
          name: overrides.name === undefined ? "Paying Owner" : overrides.name,
        },
      },
    },
  });
}

async function sendWebhook(
  body: string,
  options: { secret?: string; timestamp?: number; signature?: string | null } = {},
): Promise<Response> {
  const timestamp = options.timestamp ?? Math.floor(Date.now() / 1000);
  const signature =
    options.signature === undefined
      ? await hmacSha256Hex(options.secret ?? SECRET, `${timestamp}.${body}`)
      : options.signature;

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (signature !== null) headers["Stripe-Signature"] = `t=${timestamp},v1=${signature}`;

  return SELF.fetch(WEBHOOK, { method: "POST", headers, body });
}

async function counts(): Promise<{ users: number; businesses: number; payments: number }> {
  const users = await typedEnv.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
  const businesses = await typedEnv.DB.prepare("SELECT COUNT(*) AS n FROM businesses").first<{ n: number }>();
  const payments = await typedEnv.DB.prepare("SELECT COUNT(*) AS n FROM payments").first<{ n: number }>();
  return { users: users!.n, businesses: businesses!.n, payments: payments!.n };
}

beforeEach(async () => {
  await typedEnv.DB.batch([
    typedEnv.DB.prepare("DELETE FROM consultation_theme_outcomes"),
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

describe("Stripe webhook verification", () => {
  it("rejects a missing signature without creating records", async () => {
    const response = await sendWebhook(eventBody(), { signature: null });
    expect(response.status).toBe(400);
    expect(await counts()).toEqual({ users: 0, businesses: 0, payments: 0 });
  });

  it("rejects an invalid signature without creating records", async () => {
    const body = eventBody();
    const timestamp = Math.floor(Date.now() / 1000);
    const forged = await hmacSha256Hex("whsec_wrong_secret", `${timestamp}.${body}`);
    const response = await sendWebhook(body, { timestamp, signature: forged });
    expect(response.status).toBe(400);
    expect((await response.json()) as { code: string }).toMatchObject({ code: "INVALID_SIGNATURE" });
    expect(await counts()).toEqual({ users: 0, businesses: 0, payments: 0 });
  });

  it("rejects a tampered body signed with the original signature", async () => {
    const body = eventBody();
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = await hmacSha256Hex(SECRET, `${timestamp}.${body}`);
    const tampered = body.replace("2900", "100");
    const response = await sendWebhook(tampered, { timestamp, signature });
    expect(response.status).toBe(400);
    expect(await counts()).toEqual({ users: 0, businesses: 0, payments: 0 });
  });

  it("rejects a stale timestamp outside the tolerance window", async () => {
    const body = eventBody();
    const timestamp = Math.floor(Date.now() / 1000) - 600;
    const response = await sendWebhook(body, { timestamp });
    expect(response.status).toBe(400);
    expect(await counts()).toEqual({ users: 0, businesses: 0, payments: 0 });
  });

  it("acknowledges unhandled event types without provisioning", async () => {
    const response = await sendWebhook(
      eventBody({ type: "invoice.payment_succeeded", id: "cs_test_irrelevant" }),
    );
    expect(response.status).toBe(200);
    expect((await response.json()) as { handled: boolean }).toMatchObject({ handled: false });
    expect(await counts()).toEqual({ users: 0, businesses: 0, payments: 0 });
  });
});

describe("payment provisioning", () => {
  it("provisions user, business and confirmed payment for a paid session", async () => {
    const response = await sendWebhook(eventBody());
    expect(response.status).toBe(200);
    expect((await response.json()) as { provisioned: boolean }).toMatchObject({ provisioned: true });

    const user = await typedEnv.DB.prepare("SELECT * FROM users WHERE email = ?")
      .bind("paying@example.co.uk")
      .first<{ id: string; password_hash: string; role: string }>();
    expect(user).not.toBeNull();
    expect(user!.role).toBe("business_owner");
    expect(user!.password_hash).toMatch(/^pbkdf2\$/);

    const business = await typedEnv.DB.prepare("SELECT * FROM businesses WHERE user_id = ?")
      .bind(user!.id)
      .first<{ id: string; name: string; business_type: string }>();
    expect(business).toMatchObject({ name: "Paying Owner", business_type: "unknown" });

    const payment = await typedEnv.DB.prepare("SELECT * FROM payments WHERE stripe_session_id = ?")
      .bind("cs_test_123")
      .first<{ status: string; business_id: string; amount: number; currency: string }>();
    expect(payment).toMatchObject({
      status: "confirmed",
      business_id: business!.id,
      amount: 2900,
      currency: "gbp",
    });
  });

  it("is idempotent: duplicate deliveries create nothing new", async () => {
    const body = eventBody();
    expect((await sendWebhook(body)).status).toBe(200);
    const second = await sendWebhook(body);
    expect(second.status).toBe(200);
    expect((await second.json()) as { duplicate: boolean }).toMatchObject({ duplicate: true });
    expect(await counts()).toEqual({ users: 1, businesses: 1, payments: 1 });
  });

  it("links a second purchase for the same email to the same business", async () => {
    await sendWebhook(eventBody({ id: "cs_test_first" }));
    await sendWebhook(eventBody({ id: "cs_test_second" }));
    expect(await counts()).toEqual({ users: 1, businesses: 1, payments: 2 });
  });

  it("records an unpaid session as pending without provisioning access", async () => {
    const response = await sendWebhook(eventBody({ paymentStatus: "unpaid" }));
    expect(response.status).toBe(200);
    expect((await response.json()) as { provisioned: boolean }).toMatchObject({ provisioned: false });
    expect(await counts()).toEqual({ users: 0, businesses: 0, payments: 1 });

    const pending = await typedEnv.DB.prepare("SELECT status FROM payments WHERE stripe_session_id = ?")
      .bind("cs_test_123")
      .first<{ status: string }>();
    expect(pending!.status).toBe("pending");

    // A later paid delivery for the same session completes provisioning.
    const paid = await sendWebhook(eventBody());
    expect((await paid.json()) as { provisioned: boolean }).toMatchObject({ provisioned: true });
    const confirmed = await typedEnv.DB.prepare("SELECT status FROM payments WHERE stripe_session_id = ?")
      .bind("cs_test_123")
      .first<{ status: string }>();
    expect(confirmed!.status).toBe("confirmed");
  });

  it("does not provision when the session has no customer email", async () => {
    const response = await sendWebhook(eventBody({ email: null }));
    expect(response.status).toBe(200);
    expect((await response.json()) as { provisioned: boolean }).toMatchObject({ provisioned: false });
    expect(await counts()).toMatchObject({ users: 0, businesses: 0, payments: 1 });
  });
});

describe("payment link endpoint", () => {
  it("returns the public Payment Link without any secret", async () => {
    typedEnv.STRIPE_PAYMENT_LINK_URL = "https://buy.stripe.com/test_link";
    const response = await SELF.fetch(`${API}/api/payments/link`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { url: string };
    expect(body).toEqual({ url: "https://buy.stripe.com/test_link" });
    typedEnv.STRIPE_PAYMENT_LINK_URL = undefined;
  });

  it("returns 503 when the Payment Link is not configured", async () => {
    const response = await SELF.fetch(`${API}/api/payments/link`);
    expect(response.status).toBe(503);
  });
});

describe("payment status endpoint", () => {
  async function registerWithBusiness(): Promise<string> {
    const register = await SELF.fetch(`${API}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "status@example.co.uk", password: "status-password-123" }),
    });
    const { token } = (await register.json()) as { token: string };
    await SELF.fetch(`${API}/api/business`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: "Status Café",
        business_type: "cafe",
        workplace_location: "Leeds, England",
        jurisdiction: "England",
        worker_count: 4,
      }),
    });
    return token;
  }

  it("requires authentication", async () => {
    expect((await SELF.fetch(`${API}/api/payments/status`)).status).toBe(401);
  });

  it("returns 404 when the business has no payment", async () => {
    const token = await registerWithBusiness();
    const response = await SELF.fetch(`${API}/api/payments/status`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(404);
  });

  it("returns the latest payment for the authenticated business only", async () => {
    const token = await registerWithBusiness();
    const business = await typedEnv.DB.prepare("SELECT id FROM businesses LIMIT 1").first<{ id: string }>();
    await typedEnv.DB.prepare(
      "INSERT INTO payments (id, business_id, stripe_session_id, stripe_payment_intent, amount, currency, status, created_at) VALUES ('pay_test', ?, 'cs_status_1', 'pi_1', 2900, 'gbp', 'confirmed', ?)",
    )
      .bind(business!.id, new Date().toISOString())
      .run();

    const response = await SELF.fetch(`${API}/api/payments/status`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "confirmed", amount: 2900, currency: "gbp" });
  });
});

describe("paid-access gate", () => {
  it("blocks workspace features until a payment is confirmed", async () => {
    const register = await SELF.fetch(`${API}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "gate@example.co.uk", password: "gate-password-1234" }),
    });
    const { token } = (await register.json()) as { token: string };
    const put = await SELF.fetch(`${API}/api/business`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: "Gate Café",
        business_type: "cafe",
        workplace_location: "Leeds, England",
        jurisdiction: "England",
        worker_count: 4,
      }),
    });
    expect(put.status).toBe(200);
    const business = (await put.json()) as { id: string };
    const now = Date.now();
    const consultationBody = JSON.stringify({
      consultation_type: "proposed_policy",
      title: "Gate consultation",
      opens_at: new Date(now - 60_000).toISOString(),
      closes_at: new Date(now + 86_400_000).toISOString(),
    });

    const blocked = await SELF.fetch(`${API}/api/consultations`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: consultationBody,
    });
    expect(blocked.status).toBe(402);
    expect((await blocked.json()) as { code: string }).toMatchObject({ code: "PAYMENT_REQUIRED" });

    await typedEnv.DB.prepare(
      "INSERT INTO payments (id, business_id, stripe_session_id, stripe_payment_intent, amount, currency, status, created_at) VALUES (?, ?, ?, NULL, 2900, 'gbp', 'confirmed', ?)",
    )
      .bind(crypto.randomUUID(), business.id, `cs_gate_${crypto.randomUUID()}`, new Date().toISOString())
      .run();

    const allowed = await SELF.fetch(`${API}/api/consultations`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: consultationBody,
    });
    expect(allowed.status).toBe(201);
  });

  it("allows access when DEV_BYPASS_PAYMENT=true (temporary local testing bypass)", async () => {
    const register = await SELF.fetch(`${API}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "bypass@example.co.uk", password: "bypass-password-123" }),
    });
    const { token } = (await register.json()) as { token: string };
    await SELF.fetch(`${API}/api/business`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: "Bypass Café",
        business_type: "cafe",
        workplace_location: "Leeds, England",
        jurisdiction: "England",
        worker_count: 4,
      }),
    });

    typedEnv.DEV_BYPASS_PAYMENT = "true";
    try {
      const now = Date.now();
      const response = await SELF.fetch(`${API}/api/consultations`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          consultation_type: "proposed_policy",
          title: "Bypass consultation",
          opens_at: new Date(now - 60_000).toISOString(),
          closes_at: new Date(now + 86_400_000).toISOString(),
        }),
      });
      expect(response.status).toBe(201);
    } finally {
      typedEnv.DEV_BYPASS_PAYMENT = undefined;
    }
  });

  it("treats requests as the local owner when DEV_NO_AUTH=true (temporary testing bypass)", async () => {
    typedEnv.DEV_NO_AUTH = "true";
    typedEnv.DEV_BYPASS_PAYMENT = "true";
    try {
      const list = await SELF.fetch(`${API}/api/consultations`);
      expect(list.status).toBe(200);
      expect(await list.json()).toMatchObject({ consultations: [] });

      const business = await SELF.fetch(`${API}/api/business`);
      expect(business.status).toBe(200);
      expect(await business.json()).toMatchObject({ name: "Local Test Business" });
    } finally {
      typedEnv.DEV_NO_AUTH = undefined;
      typedEnv.DEV_BYPASS_PAYMENT = undefined;
    }
  });
});
