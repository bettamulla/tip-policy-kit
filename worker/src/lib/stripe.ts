/**
 * Minimal Stripe webhook signature verification using Web Crypto.
 * Implements Stripe's documented scheme: `Stripe-Signature: t=<unix>,v1=<hmac>`.
 * The signed payload is `${t}.${rawBody}` with HMAC-SHA256 and the webhook
 * endpoint secret. No Stripe SDK is needed on Workers.
 */

const DEFAULT_TOLERANCE_SECONDS = 300;

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

interface ParsedSignature {
  timestamp: number | null;
  signatures: string[];
}

function parseSignatureHeader(header: string): ParsedSignature {
  const parsed: ParsedSignature = { timestamp: null, signatures: [] };
  for (const part of header.split(",")) {
    const trimmed = part.trim();
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    const key = trimmed.slice(0, separator);
    const value = trimmed.slice(separator + 1);
    if (key === "t" && /^\d+$/.test(value)) {
      parsed.timestamp = Number(value);
    } else if (key === "v1" && /^[0-9a-f]{64}$/i.test(value)) {
      parsed.signatures.push(value.toLowerCase());
    }
  }
  return parsed;
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)),
  );
  return Array.from(mac, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function verifyStripeSignature(
  payload: string,
  signatureHeader: string | null,
  secret: string,
  toleranceSeconds = DEFAULT_TOLERANCE_SECONDS,
  nowMs = Date.now(),
): Promise<boolean> {
  if (!signatureHeader || !secret) return false;
  const { timestamp, signatures } = parseSignatureHeader(signatureHeader);
  if (timestamp === null || signatures.length === 0) return false;
  if (Math.abs(nowMs / 1000 - timestamp) > toleranceSeconds) return false;

  const expected = await hmacSha256Hex(secret, `${timestamp}.${payload}`);
  return signatures.some((signature) => constantTimeEqualHex(signature, expected));
}

export interface CheckoutSession {
  id: string;
  payment_intent?: string | null;
  payment_status?: string | null;
  amount_total?: number | null;
  currency?: string | null;
  customer_details?: {
    email?: string | null;
    name?: string | null;
  } | null;
}

export interface StripeEvent {
  id?: string;
  type?: string;
  data?: {
    object?: CheckoutSession & Record<string, unknown>;
  };
}

/** Validates the parts of a Stripe event this application relies on. */
export function parseCheckoutEvent(raw: unknown): { event: StripeEvent; session: CheckoutSession } | null {
  if (typeof raw !== "object" || raw === null) return null;
  const event = raw as StripeEvent;
  if (typeof event.type !== "string") return null;
  const session = event.data?.object;
  if (typeof session !== "object" || session === null) return null;
  if (typeof session.id !== "string" || !/^cs_[A-Za-z0-9_]+$/.test(session.id)) return null;
  return { event, session };
}
