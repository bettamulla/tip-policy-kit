import {
  getBusinessByUserId,
  listConsultationsByBusiness,
  listPaymentsByBusiness,
  listPoliciesByBusiness,
  listRemindersByBusiness,
  listSummariesByBusiness,
  listThemeOutcomesByBusiness,
  upsertBusiness,
} from "../lib/db";
import { parseJsonBody, validateBusinessInput, ValidationError } from "../lib/validation";
import { isResponse, requireAuth } from "../middleware/auth";
import { errorResponse, jsonResponse } from "../middleware/errors";
import type { Env } from "../index";

export async function handleBusinessRequest(request: Request, env: Env): Promise<Response> {
  const path = new URL(request.url).pathname;
  const method = request.method;

  if (path !== "/api/business" && path !== "/api/business/export") {
    return errorResponse("Not found", "NOT_FOUND", 404);
  }

  const auth = await requireAuth(request, env);
  if (isResponse(auth)) return auth;

  if (path === "/api/business/export") {
    if (method !== "GET") {
      return errorResponse("Method not allowed", "METHOD_NOT_ALLOWED", 405);
    }
    return exportBusinessData(env, auth.user);
  }

  if (method === "GET") {
    const business = await getBusinessByUserId(env.DB, auth.user.id);
    if (!business) {
      return errorResponse("No business profile found", "NOT_FOUND", 404);
    }
    return jsonResponse(business);
  }

  if (method === "PUT") {
    try {
      const body = await parseJsonBody(request);
      const input = validateBusinessInput(body);
      const business = await upsertBusiness(env.DB, auth.user.id, input, new Date().toISOString());
      return jsonResponse(business);
    } catch (error) {
      if (error instanceof ValidationError) {
        return errorResponse(error.message, "VALIDATION_ERROR", 400);
      }
      throw error;
    }
  }

  return errorResponse("Method not allowed", "METHOD_NOT_ALLOWED", 405);
}

/**
 * GDPR-style portability export of the customer's own records.
 * Worker consultation responses are excluded: they are personal data about
 * staff that this product deliberately never exposes to the employer.
 */
async function exportBusinessData(
  env: Env,
  user: { id: string; email: string },
): Promise<Response> {
  const business = await getBusinessByUserId(env.DB, user.id);
  if (!business) {
    return errorResponse("No business profile found", "NOT_FOUND", 404);
  }

  const [consultations, summaries, themeOutcomes, policies, payments, reminders] = await Promise.all([
    listConsultationsByBusiness(env.DB, business.id),
    listSummariesByBusiness(env.DB, business.id),
    listThemeOutcomesByBusiness(env.DB, business.id),
    listPoliciesByBusiness(env.DB, business.id),
    listPaymentsByBusiness(env.DB, business.id),
    listRemindersByBusiness(env.DB, business.id),
  ]);

  const payload = {
    product: "Vailmoot",
    exported_at: new Date().toISOString(),
    account: { email: user.email },
    business,
    consultations,
    consultation_summaries: summaries,
    consultation_theme_outcomes: themeOutcomes,
    policies,
    payments,
    review_reminders: reminders,
    note: "Individual worker consultation responses are not included in this export. They are kept server-side for summary generation and deleted after the retention period. Contact the service operator if you need more.",
  };

  const filename = `tip-policy-kit-export-${payload.exported_at.slice(0, 10)}.json`;
  return new Response(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
