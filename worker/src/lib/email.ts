/**
 * Transactional email via Resend (https://resend.com/docs).
 * Credentials are human-controlled Cloudflare secrets. When they are absent
 * nothing is sent and the caller is told so; the app never pretends an email
 * was delivered.
 */

import type { Env } from "../index";

export type EmailResult = "sent" | "not_configured" | "failed";

const RESEND_ENDPOINT = "https://api.resend.com/emails";

export async function sendTransactionalEmail(
  env: Env,
  to: string,
  subject: string,
  text: string,
): Promise<EmailResult> {
  if (!env.EMAIL_API_KEY || !env.EMAIL_FROM) {
    console.log(`[email not configured] "${subject}" to ${to}`);
    return "not_configured";
  }

  let response: Response;
  try {
    response = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.EMAIL_API_KEY}`,
      },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text }),
      signal: AbortSignal.timeout(5000),
    });
  } catch (error) {
    console.error("Email request failed", error);
    return "failed";
  }

  if (!response.ok) {
    console.error(`Email provider returned ${response.status}`);
    return "failed";
  }
  return "sent";
}
