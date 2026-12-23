import { getBusinessByUserId, upsertBusiness } from "../lib/db";
import { parseJsonBody, validateBusinessInput, ValidationError } from "../lib/validation";
import { isResponse, requireAuth } from "../middleware/auth";
import { errorResponse, jsonResponse } from "../middleware/errors";
import type { Env } from "../index";

export async function handleBusinessRequest(request: Request, env: Env): Promise<Response> {
  const path = new URL(request.url).pathname;
  const method = request.method;

  if (path !== "/api/business") {
    return errorResponse("Not found", "NOT_FOUND", 404);
  }

  const auth = await requireAuth(request, env);
  if (isResponse(auth)) return auth;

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
