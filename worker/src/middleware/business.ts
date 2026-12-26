import { createPlaceholderBusiness, getBusinessByUserId, hasConfirmedPayment, type BusinessRecord } from "../lib/db";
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
  let business = await getBusinessByUserId(env.DB, auth.user.id);
  if (!business && env.DEV_NO_AUTH === "true") {
    business = await createPlaceholderBusiness(
      env.DB,
      auth.user.id,
      "Local Test Business",
      new Date().toISOString(),
    );
  }
  if (!business) {
    return errorResponse(
      "Complete your business profile before continuing",
      "BUSINESS_REQUIRED",
      400,
    );
  }
  // TEMPORARY local-testing bypass: set DEV_BYPASS_PAYMENT=true in
  // worker/.dev.vars (never in production) to skip the payment gate while
  // testing. Remove the flag (and this check) before launch.
  if (
    env.DEV_BYPASS_PAYMENT !== "true" &&
    !(await hasConfirmedPayment(env.DB, business.id))
  ) {
    return errorResponse(
      "Payment is required before using the workspace. Complete checkout to continue.",
      "PAYMENT_REQUIRED",
      402,
    );
  }
  return { business };
}
