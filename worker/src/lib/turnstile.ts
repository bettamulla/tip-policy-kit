/**
 * Cloudflare Turnstile server-side verification.
 * Fails closed: without a configured secret, submissions are refused.
 * Local dev uses Cloudflare's published always-pass test keys.
 */

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export type TurnstileResult = "success" | "failed" | "not_configured" | "unavailable";

export async function verifyTurnstile(
  secret: string | undefined,
  token: string,
  remoteIp?: string,
): Promise<TurnstileResult> {
  if (!secret) return "not_configured";
  if (!token || token.length > 2048) return "failed";

  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp && remoteIp !== "unknown") body.set("remoteip", remoteIp);

  let response: Response;
  try {
    response = await fetch(SITEVERIFY_URL, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(5000),
    });
  } catch (error) {
    console.error("Turnstile verification request failed", error);
    return "unavailable";
  }

  if (!response.ok) return "unavailable";

  const data = (await response.json()) as { success?: boolean };
  return data.success === true ? "success" : "failed";
}
