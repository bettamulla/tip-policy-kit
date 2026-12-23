import { sha256Hex } from "../lib/crypto";
import {
  closeConsultation,
  createConsultation,
  getBusinessById,
  getBusinessByUserId,
  getConsultationById,
  getConsultationForBusiness,
  getSubmissionAggregate,
  insertSubmissionIfNew,
  listConsultationsByBusiness,
  updateConsultation,
  type BusinessRecord,
  type ConsultationInput,
  type ConsultationRecord,
} from "../lib/db";
import { verifyTurnstile } from "../lib/turnstile";
import { parseJsonBody, ValidationError } from "../lib/validation";
import { isResponse, requireAuth } from "../middleware/auth";
import { errorResponse, jsonResponse } from "../middleware/errors";
import { checkRateLimit, clientIp } from "../middleware/rateLimit";
import type { Env } from "../index";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONSULTATION_TYPES = new Set(["proposed_policy", "policy_revision"]);
const MAX_FEEDBACK_LENGTH = 5000;
const K_MIN = 5;

type OwnerContext = { business: BusinessRecord } | Response;

export async function handleConsultationsRequest(request: Request, env: Env): Promise<Response> {
  const segments = new URL(request.url).pathname.split("/").filter(Boolean);
  const rest = segments.slice(2); // after /api/consultations

  if (rest.length === 0) {
    if (request.method === "GET") return listConsultations(request, env);
    if (request.method === "POST") return createConsultationRoute(request, env);
    return errorResponse("Method not allowed", "METHOD_NOT_ALLOWED", 405);
  }

  const id = rest[0]!;
  if (!UUID_RE.test(id)) {
    return errorResponse("Consultation not found", "NOT_FOUND", 404);
  }

  if (rest.length === 1) {
    if (request.method === "GET") return getConsultation(request, env, id);
    if (request.method === "PUT") return updateConsultationRoute(request, env, id);
    return errorResponse("Method not allowed", "METHOD_NOT_ALLOWED", 405);
  }

  const action = rest[1];
  if (rest.length === 2 && action === "close" && request.method === "POST") {
    return closeConsultationRoute(request, env, id);
  }
  if (rest.length === 2 && action === "submissions") {
    if (request.method === "POST") return submitFeedback(request, env, id);
    if (request.method === "GET") return listSubmissions(request, env, id);
  }
  if (rest.length === 2 && action === "public" && request.method === "GET") {
    return publicConsultation(env, id);
  }

  return errorResponse("Not found", "NOT_FOUND", 404);
}

async function requireOwner(request: Request, env: Env): Promise<OwnerContext> {
  const auth = await requireAuth(request, env);
  if (isResponse(auth)) return auth;
  const business = await getBusinessByUserId(env.DB, auth.user.id);
  if (!business) {
    return errorResponse(
      "Complete your business profile before managing consultations",
      "BUSINESS_REQUIRED",
      400,
    );
  }
  return { business };
}

function parseIsoDate(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ValidationError(`${field} is required`);
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) {
    throw new ValidationError(`${field} must be a valid date`);
  }
  return new Date(ms).toISOString();
}

function validateConsultationInput(
  body: Record<string, unknown>,
  existing?: ConsultationRecord,
): ConsultationInput {
  const consultationType = existing?.consultation_type ?? body.consultation_type;
  if (typeof consultationType !== "string" || !CONSULTATION_TYPES.has(consultationType)) {
    throw new ValidationError(
      "consultation_type must be proposed_policy or policy_revision",
    );
  }

  const rawTitle = body.title ?? existing?.title;
  if (typeof rawTitle !== "string" || rawTitle.trim() === "" || rawTitle.trim().length > 200) {
    throw new ValidationError("title is required and must be at most 200 characters");
  }

  const rawDescription = body.description ?? existing?.description;
  if (rawDescription !== undefined && rawDescription !== null) {
    if (typeof rawDescription !== "string" || rawDescription.length > 2000) {
      throw new ValidationError("description must be at most 2000 characters");
    }
  }

  const opensAt = parseIsoDate(body.opens_at ?? existing?.opens_at, "opens_at");
  const closesAt = parseIsoDate(body.closes_at ?? existing?.closes_at, "closes_at");
  if (Date.parse(opensAt) >= Date.parse(closesAt)) {
    throw new ValidationError("opens_at must be before closes_at");
  }

  const representative = body.representative_involved ?? Boolean(existing?.representative_involved);
  if (typeof representative !== "boolean") {
    throw new ValidationError("representative_involved must be a boolean");
  }

  const description =
    rawDescription === undefined || rawDescription === null
      ? null
      : String(rawDescription).trim() || null;

  return {
    consultation_type: consultationType,
    title: rawTitle.trim(),
    description,
    opens_at: opensAt,
    closes_at: closesAt,
    representative_involved: representative ? 1 : 0,
  };
}

async function listConsultations(request: Request, env: Env): Promise<Response> {
  const owner = await requireOwner(request, env);
  if (isResponse(owner)) return owner;
  const consultations = await listConsultationsByBusiness(env.DB, owner.business.id);
  return jsonResponse({ consultations });
}

async function createConsultationRoute(request: Request, env: Env): Promise<Response> {
  const owner = await requireOwner(request, env);
  if (isResponse(owner)) return owner;
  try {
    const body = await parseJsonBody(request);
    const input = validateConsultationInput(body);
    const consultation = await createConsultation(
      env.DB,
      owner.business.id,
      input,
      new Date().toISOString(),
    );
    return jsonResponse(consultation, 201);
  } catch (error) {
    if (error instanceof ValidationError) {
      return errorResponse(error.message, "VALIDATION_ERROR", 400);
    }
    throw error;
  }
}

async function getConsultation(request: Request, env: Env, id: string): Promise<Response> {
  const owner = await requireOwner(request, env);
  if (isResponse(owner)) return owner;
  const consultation = await getConsultationForBusiness(env.DB, id, owner.business.id);
  if (!consultation) return errorResponse("Consultation not found", "NOT_FOUND", 404);
  const aggregate = await getSubmissionAggregate(env.DB, id);
  return jsonResponse({
    ...consultation,
    submission_count: aggregate.total,
    first_submitted_at: aggregate.first_submitted_at,
    last_submitted_at: aggregate.last_submitted_at,
  });
}

async function updateConsultationRoute(request: Request, env: Env, id: string): Promise<Response> {
  const owner = await requireOwner(request, env);
  if (isResponse(owner)) return owner;
  const existing = await getConsultationForBusiness(env.DB, id, owner.business.id);
  if (!existing) return errorResponse("Consultation not found", "NOT_FOUND", 404);
  if (existing.status !== "open") {
    return errorResponse("Closed consultations cannot be edited", "CONSULTATION_CLOSED", 409);
  }
  try {
    const body = await parseJsonBody(request);
    const input = validateConsultationInput(body, existing);
    const updated = await updateConsultation(
      env.DB,
      id,
      owner.business.id,
      {
        title: input.title,
        description: input.description,
        opens_at: input.opens_at,
        closes_at: input.closes_at,
        representative_involved: input.representative_involved,
      },
      new Date().toISOString(),
    );
    return jsonResponse(updated);
  } catch (error) {
    if (error instanceof ValidationError) {
      return errorResponse(error.message, "VALIDATION_ERROR", 400);
    }
    throw error;
  }
}

async function closeConsultationRoute(request: Request, env: Env, id: string): Promise<Response> {
  const owner = await requireOwner(request, env);
  if (isResponse(owner)) return owner;
  const existing = await getConsultationForBusiness(env.DB, id, owner.business.id);
  if (!existing) return errorResponse("Consultation not found", "NOT_FOUND", 404);
  if (existing.status !== "open") {
    return errorResponse("Consultation is already closed", "CONSULTATION_CLOSED", 409);
  }
  await closeConsultation(env.DB, id, owner.business.id, new Date().toISOString());
  return jsonResponse({ status: "closed" });
}

async function listSubmissions(request: Request, env: Env, id: string): Promise<Response> {
  const owner = await requireOwner(request, env);
  if (isResponse(owner)) return owner;
  const consultation = await getConsultationForBusiness(env.DB, id, owner.business.id);
  if (!consultation) return errorResponse("Consultation not found", "NOT_FOUND", 404);

  const aggregate = await getSubmissionAggregate(env.DB, id);
  return jsonResponse({
    total: aggregate.total,
    first_submitted_at: aggregate.first_submitted_at,
    last_submitted_at: aggregate.last_submitted_at,
    k_min: K_MIN,
    meets_disclosure_threshold: aggregate.total >= K_MIN,
    note: "Individual responses are never shown. Themes and agreement are produced in the anonymised summary.",
  });
}

async function publicConsultation(env: Env, id: string): Promise<Response> {
  const consultation = await getConsultationById(env.DB, id);
  if (!consultation) return errorResponse("Consultation not found", "NOT_FOUND", 404);
  const business = await getBusinessById(env.DB, consultation.business_id);

  return jsonResponse({
    id: consultation.id,
    title: consultation.title,
    description: consultation.description,
    opens_at: consultation.opens_at,
    closes_at: consultation.closes_at,
    status: consultation.status,
    business_name: business?.name ?? null,
  });
}

async function submitFeedback(request: Request, env: Env, id: string): Promise<Response> {
  const consultation = await getConsultationById(env.DB, id);
  if (!consultation) return errorResponse("Consultation not found", "NOT_FOUND", 404);

  const nowMs = Date.now();
  const isOpen =
    consultation.status === "open" &&
    nowMs >= Date.parse(consultation.opens_at) &&
    nowMs <= Date.parse(consultation.closes_at);
  if (!isOpen) {
    return errorResponse("This consultation is not accepting responses", "CONSULTATION_CLOSED", 409);
  }

  const ip = clientIp(request);
  const limited = checkRateLimit(`consult:${ip}`, 3, 60 * 60 * 1000);
  if (limited) return limited;

  let feedbackText: string;
  let turnstileToken: string;
  try {
    const body = await parseJsonBody(request);
    if (typeof body.feedback_text !== "string") {
      throw new ValidationError("feedback_text is required");
    }
    feedbackText = body.feedback_text.trim();
    if (feedbackText.length === 0 || feedbackText.length > MAX_FEEDBACK_LENGTH) {
      throw new ValidationError(
        `feedback_text must be between 1 and ${MAX_FEEDBACK_LENGTH} characters`,
      );
    }
    if (typeof body.turnstile_token !== "string" || body.turnstile_token === "") {
      throw new ValidationError("turnstile_token is required");
    }
    turnstileToken = body.turnstile_token;
  } catch (error) {
    if (error instanceof ValidationError) {
      return errorResponse(error.message, "VALIDATION_ERROR", 400);
    }
    throw error;
  }

  const turnstile = await verifyTurnstile(env.TURNSTILE_SECRET_KEY, turnstileToken, ip);
  if (turnstile === "not_configured") {
    return errorResponse("Spam protection is not configured", "TURNSTILE_NOT_CONFIGURED", 503);
  }
  if (turnstile === "unavailable") {
    return errorResponse("Spam protection is unavailable, try again later", "TURNSTILE_UNAVAILABLE", 502);
  }
  if (turnstile === "failed") {
    return errorResponse("Spam protection check failed", "TURNSTILE_FAILED", 400);
  }

  const now = new Date(nowMs).toISOString();
  const dayBucket = now.slice(0, 10);
  const submissionHash = await sha256Hex(`${ip}|${consultation.id}|${dayBucket}`);
  const inserted = await insertSubmissionIfNew(env.DB, consultation.id, submissionHash, feedbackText, now);
  if (!inserted) {
    return errorResponse(
      "A response from this device was already recorded today",
      "DUPLICATE_SUBMISSION",
      409,
    );
  }

  return jsonResponse({ submitted: true }, 201);
}
