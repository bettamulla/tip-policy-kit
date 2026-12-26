import { getBusinessByUserId, hasConfirmedPayment, type BusinessRecord } from "../lib/db";
import { errorResponse } from "./errors";
import { isResponse, requireAuth } from "./auth";
import type { Env } from "../index";

export type BusinessContext = { business: BusinessRecord } | Response;

/**
 * Requires a valid session and returns the caller's business profile.
 * Every business-scoped query must pass that business ID to its SQL.
 */
export async function requireBusinessOwner(
  request: Request,
  env: Env,
): Promise<BusinessContext> {
  const auth = await requireAuth(request, env);
  if (isResponse(auth)) return auth;
  const business = await getBusinessByUserId(env.DB, auth.user.id);
  if (!business) {
    return errorResponse(
      "Complete your business profile before continuing",
      "BUSINESS_REQUIRED",
      400,
    );
  }
  if (!(await hasConfirmedPayment(env.DB, business.id))) {
    return errorResponse(
      "Payment is required before using the workspace. Complete checkout to continue.",
      "PAYMENT_REQUIRED",
      402,
    );
  }
  return { business };
}
