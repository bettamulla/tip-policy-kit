export interface ApiErrorBody {
  error: string;
  code: string;
}

export function errorResponse(
  message: string,
  code: string,
  status: number,
): Response {
  const body: ApiErrorBody = { error: message, code };
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
