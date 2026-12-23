import type { Env } from "../index";
import { errorResponse, jsonResponse } from "../middleware/errors";

export async function handleRequest(
  request: Request,
  _env: Env,
  _ctx: ExecutionContext,
): Promise<Response> {
  const url = new URL(request.url);

  if (request.method === "GET" && url.pathname === "/api/health") {
    return jsonResponse({ status: "ok" });
  }

  return errorResponse("Not found", "NOT_FOUND", 404);
}
