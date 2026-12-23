import type { Env } from "../index";
import { errorResponse, jsonResponse } from "../middleware/errors";
import { handleAuthRequest } from "./auth";
import { handleBusinessRequest } from "./business";
import { handleConsultationsRequest } from "./consultations";
import { handleCronRequest } from "./cron";
import { handlePaymentsRequest } from "./payments";
import { handlePoliciesRequest } from "./policies";

export async function handleRequest(
  request: Request,
  env: Env,
  _ctx: ExecutionContext,
): Promise<Response> {
  const path = new URL(request.url).pathname;

  if (request.method === "GET" && path === "/api/health") {
    return jsonResponse({ status: "ok" });
  }
  if (path.startsWith("/api/auth/")) {
    return handleAuthRequest(request, env);
  }
  if (path === "/api/business" || path.startsWith("/api/business/")) {
    return handleBusinessRequest(request, env);
  }
  if (path.startsWith("/api/payments/")) {
    return handlePaymentsRequest(request, env);
  }
  if (path.startsWith("/api/consultations")) {
    return handleConsultationsRequest(request, env);
  }
  if (path.startsWith("/api/policies")) {
    return handlePoliciesRequest(request, env);
  }
  if (path.startsWith("/api/cron/")) {
    return handleCronRequest(request, env);
  }

  return errorResponse("Not found", "NOT_FOUND", 404);
}
