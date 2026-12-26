import { processDueReminders } from "./lib/reminders";
import { processRetention } from "./lib/retention";
import { handleRequest } from "./routes/router";
import { corsHeaders, preflightResponse } from "./middleware/cors";
import { errorResponse } from "./middleware/errors";

export interface Env {
  DB: D1Database;
  PAGES_ORIGIN: string;
  ALLOWED_ORIGINS?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_PAYMENT_LINK_URL?: string;
  TURNSTILE_SECRET_KEY?: string;
  CRON_SECRET?: string;
  EMAIL_API_KEY?: string;
  EMAIL_FROM?: string;
  DEV_LOG_RESET_TOKENS?: string;
  DEV_BYPASS_PAYMENT?: string;
  DEV_NO_AUTH?: string;
  CONSULTATION_RETENTION_DAYS?: string;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (request.method === "OPTIONS") {
      return preflightResponse(request, env);
    }

    try {
      const response = await handleRequest(request, env, ctx);
      return withCors(response, request, env);
    } catch (error) {
      console.error("Unhandled worker error", error);
      return withCors(errorResponse("Internal server error", "INTERNAL_ERROR", 500), request, env);
    }
  },

  async scheduled(_event: ScheduledEvent, env: Env, _ctx: ExecutionContext): Promise<void> {
    try {
      const reminders = await processDueReminders(env);
      console.log(`Reminder run: ${JSON.stringify(reminders)}`);
      const retention = await processRetention(env);
      console.log(`Retention run: ${JSON.stringify(retention)}`);
    } catch (error) {
      console.error("Scheduled job failed", error);
    }
  },
};

function withCors(response: Response, request: Request, env: Env): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(corsHeaders(request, env))) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
