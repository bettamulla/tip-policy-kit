import { constantTimeEqualHex, sha256Hex } from "../lib/crypto";
import { processDueReminders } from "../lib/reminders";
import { processRetention } from "../lib/retention";
import { errorResponse, jsonResponse } from "../middleware/errors";
import type { Env } from "../index";

/**
 * Manual trigger for the scheduled reminder job (also fired by the Workers
 * cron trigger). Protected by CRON_SECRET via `Authorization: Bearer` or
 * `X-Cron-Secret`; comparison is done on SHA-256 digests, constant time.
 */
export async function handleCronRequest(request: Request, env: Env): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (path !== "/api/cron/reminders" && path !== "/api/cron/maintenance") {
    return errorResponse("Not found", "NOT_FOUND", 404);
  }
  if (request.method !== "POST") {
    return errorResponse("Method not allowed", "METHOD_NOT_ALLOWED", 405);
  }

  const secret = env.CRON_SECRET;
  if (!secret) {
    return errorResponse("Cron is not configured", "CRON_NOT_CONFIGURED", 500);
  }

  const authorization = request.headers.get("Authorization");
  const bearer = authorization ? /^Bearer\s+(.+)$/i.exec(authorization.trim())?.[1] : undefined;
  const provided = request.headers.get("X-Cron-Secret") ?? bearer ?? "";

  const [providedHash, secretHash] = await Promise.all([sha256Hex(provided), sha256Hex(secret)]);
  if (!constantTimeEqualHex(providedHash, secretHash)) {
    return errorResponse("Unauthorized", "UNAUTHORIZED", 401);
  }

  if (path === "/api/cron/maintenance") {
    return jsonResponse(await processRetention(env));
  }
  return jsonResponse(await processDueReminders(env));
}
