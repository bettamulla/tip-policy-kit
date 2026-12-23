import { generateToken, hashPassword } from "../lib/crypto";
import {
  confirmPayment,
  createPendingPayment,
  createPlaceholderBusiness,
  createUser,
  getBusinessByUserId,
  getLatestPaymentByBusinessId,
  getPaymentBySessionId,
  getUserByEmail,
  isUniqueConstraintError,
  type UserRecord,
} from "../lib/db";
import { parseCheckoutEvent, verifyStripeSignature, type CheckoutSession } from "../lib/stripe";
import { isResponse, requireAuth } from "../middleware/auth";
import { errorResponse, jsonResponse } from "../middleware/errors";
import type { Env } from "../index";

const MAX_WEBHOOK_BYTES = 65_536;
const PROVISION_EVENTS = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
]);

export async function handlePaymentsRequest(request: Request, env: Env): Promise<Response> {
  const path = new URL(request.url).pathname;

  if (path === "/api/payments/webhook") {
    if (request.method !== "POST") {
      return errorResponse("Method not allowed", "METHOD_NOT_ALLOWED", 405);
    }
    return handleWebhook(request, env);
  }

  if (path === "/api/payments/status") {
    if (request.method !== "GET") {
      return errorResponse("Method not allowed", "METHOD_NOT_ALLOWED", 405);
    }
    return handleStatus(request, env);
  }

  if (path === "/api/payments/link") {
    if (request.method !== "GET") {
      return errorResponse("Method not allowed", "METHOD_NOT_ALLOWED", 405);
    }
    return handleLink(env);
  }

  return errorResponse("Not found", "NOT_FOUND", 404);
}

async function handleWebhook(request: Request, env: Env): Promise<Response> {
  const secret = env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    console.error("STRIPE_WEBHOOK_SECRET is not configured");
    return errorResponse("Webhook is not configured", "WEBHOOK_NOT_CONFIGURED", 500);
  }

  const declaredLength = Number(request.headers.get("Content-Length") ?? "0");
  if (declaredLength > MAX_WEBHOOK_BYTES) {
    return errorResponse("Payload too large", "PAYLOAD_TOO_LARGE", 413);
  }

  const payload = await request.text();
  if (new TextEncoder().encode(payload).byteLength > MAX_WEBHOOK_BYTES) {
    return errorResponse("Payload too large", "PAYLOAD_TOO_LARGE", 413);
  }

  const valid = await verifyStripeSignature(
    payload,
    request.headers.get("Stripe-Signature"),
    secret,
  );
  if (!valid) {
    return errorResponse("Invalid Stripe signature", "INVALID_SIGNATURE", 400);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return errorResponse("Invalid JSON payload", "INVALID_PAYLOAD", 400);
  }

  const checkout = parseCheckoutEvent(parsed);
  if (!checkout) {
    return errorResponse("Unsupported event payload", "INVALID_PAYLOAD", 400);
  }

  const { event, session } = checkout;
  if (!event.type || !PROVISION_EVENTS.has(event.type)) {
    // Acknowledged so Stripe does not retry events this app does not handle.
    return jsonResponse({ received: true, handled: false });
  }

  const now = new Date().toISOString();
  const amount = typeof session.amount_total === "number" ? session.amount_total : 0;
  const currency = (session.currency ?? "gbp").toLowerCase();
  const paymentIntent = session.payment_intent ?? null;

  if (session.payment_status !== "paid") {
    await createPendingPayment(env.DB, session.id, amount, currency, paymentIntent, now);
    return jsonResponse({ received: true, provisioned: false });
  }

  const existing = await getPaymentBySessionId(env.DB, session.id);
  if (existing?.status === "confirmed" && existing.business_id) {
    return jsonResponse({ received: true, provisioned: true, duplicate: true });
  }

  await createPendingPayment(env.DB, session.id, amount, currency, paymentIntent, now);
  const user = await findOrProvisionUser(env, session, now);
  if (!user) {
    console.error(`Checkout session ${session.id} has no customer email; access not provisioned`);
    return jsonResponse({ received: true, provisioned: false });
  }

  const business = await createPlaceholderBusiness(
    env.DB,
    user.id,
    placeholderBusinessName(session),
    now,
  );
  if (!business) {
    return errorResponse("Could not provision business", "PROVISIONING_ERROR", 500);
  }

  await confirmPayment(env.DB, session.id, business.id, paymentIntent);
  return jsonResponse({ received: true, provisioned: true });
}

async function findOrProvisionUser(
  env: Env,
  session: CheckoutSession,
  now: string,
): Promise<UserRecord | null> {
  const email = session.customer_details?.email?.trim().toLowerCase();
  if (!email) return null;

  const existing = await getUserByEmail(env.DB, email);
  if (existing) return existing;

  // Customers set their own password through account recovery; this random
  // value is never disclosed, so it cannot be used to sign in.
  const passwordHash = await hashPassword(generateToken());
  try {
    return await createUser(env.DB, email, passwordHash, now);
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return getUserByEmail(env.DB, email);
    }
    throw error;
  }
}

function placeholderBusinessName(session: CheckoutSession): string {
  const name = session.customer_details?.name?.trim();
  return name && name.length <= 200 ? name : "My business";
}

/** Public Payment Link URL for the frontend; contains no secret key. */
function handleLink(env: Env): Response {
  const url = env.STRIPE_PAYMENT_LINK_URL;
  if (!url) {
    return errorResponse("Checkout is not configured", "NOT_CONFIGURED", 503);
  }
  return jsonResponse({ url });
}

async function handleStatus(request: Request, env: Env): Promise<Response> {
  const auth = await requireAuth(request, env);
  if (isResponse(auth)) return auth;

  const business = await getBusinessByUserId(env.DB, auth.user.id);
  if (!business) {
    return errorResponse("No business profile found", "NOT_FOUND", 404);
  }

  const payment = await getLatestPaymentByBusinessId(env.DB, business.id);
  if (!payment) {
    return errorResponse("No payment found", "NOT_FOUND", 404);
  }

  return jsonResponse({
    status: payment.status,
    amount: payment.amount,
    currency: payment.currency,
    created_at: payment.created_at,
  });
}
