import { sha256Hex } from "../lib/crypto";
import {
  closeConsultation,
  createConsultation,
  deleteThemeOutcome,
  getBusinessById,
  getBusinessByUserId,
  getConsultationById,
  getConsultationForBusiness,
  getSubmissionAggregate,
  getSubmissionTexts,
  getSummaryByConsultationId,
  insertSubmissionIfNew,
  listConsultationsByBusiness,
  listThemeOutcomes,
  markConsultationPublished,
  publishSummary,
  publishThemeOutcomes,
  updateConsultation,
  updateSummaryText,
  upsertSummary,
  upsertThemeOutcome,
  type ConsultationInput,
  type ConsultationRecord,
  type ConsultationSummaryRecord,
} from "../lib/db";
import { requireBusinessOwner } from "../middleware/business";
import { generateSummary, K_MIN, THEMES, type ThemeResult } from "../lib/summary";
import { verifyTurnstile } from "../lib/turnstile";
import { parseJsonBody, ValidationError } from "../lib/validation";
import { extractBearerToken, isResponse, requireAuth } from "../middleware/auth";
import { errorResponse, jsonResponse } from "../middleware/errors";
import { checkRateLimit, clientIp } from "../middleware/rateLimit";
import type { Env } from "../index";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONSULTATION_TYPES = new Set(["proposed_policy", "policy_revision"]);
const THEME_IDS = new Set(THEMES.map((theme) => theme.id));
const MAX_FEEDBACK_LENGTH = 5000;
const MAX_OUTCOME_LENGTH = 2000;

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
  if (rest.length === 2 && action === "summary") {
    if (request.method === "GET") return getSummaryRoute(request, env, id);
    if (request.method === "PUT") return updateSummaryRoute(request, env, id);
  }
  if (rest.length === 3 && rest[1] === "summary") {
    if (rest[2] === "generate" && request.method === "POST") return generateSummaryRoute(request, env, id);
    if (rest[2] === "publish" && request.method === "POST") return publishSummaryRoute(request, env, id);
    if (rest[2] === "download" && request.method === "GET") return downloadSummaryRoute(request, env, id);
    if (rest[2] === "outcomes" && request.method === "GET") return getThemeOutcomesRoute(request, env, id);
    if (rest[2] === "outcomes" && request.method === "PUT") return updateThemeOutcomeRoute(request, env, id);
  }
  if (
    rest.length === 4 &&
    rest[1] === "summary" &&
    rest[2] === "outcomes" &&
    rest[3] === "publish" &&
    request.method === "POST"
  ) {
    return publishThemeOutcomesRoute(request, env, id);
  }

  return errorResponse("Not found", "NOT_FOUND", 404);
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

  const rawRepresentativeName = body.representative_name ?? existing?.representative_name;
  if (
    rawRepresentativeName !== undefined &&
    rawRepresentativeName !== null &&
    (typeof rawRepresentativeName !== "string" || rawRepresentativeName.length > 200)
  ) {
    throw new ValidationError("representative_name must be at most 200 characters");
  }
  const representativeName =
    rawRepresentativeName === undefined || rawRepresentativeName === null
      ? null
      : String(rawRepresentativeName).trim() || null;

  const rawRepresentativeRole = body.representative_role ?? existing?.representative_role;
  if (
    rawRepresentativeRole !== undefined &&
    rawRepresentativeRole !== null &&
    (typeof rawRepresentativeRole !== "string" || rawRepresentativeRole.length > 200)
  ) {
    throw new ValidationError("representative_role must be at most 200 characters");
  }
  const representativeRole =
    rawRepresentativeRole === undefined || rawRepresentativeRole === null
      ? null
      : String(rawRepresentativeRole).trim() || null;

  const rawInvolvedAt = body.representative_involved_at ?? existing?.representative_involved_at;
  const representativeInvolvedAt =
    rawInvolvedAt === undefined || rawInvolvedAt === null || rawInvolvedAt === ""
      ? null
      : parseIsoDate(rawInvolvedAt, "representative_involved_at");

  const description =
    rawDescription === undefined || rawDescription === null
      ? null
      : String(rawDescription).trim() || null;

  const rawInvite = body.invite_method ?? existing?.invite_method;
  if (rawInvite !== undefined && rawInvite !== null) {
    if (typeof rawInvite !== "string" || rawInvite.length > 200) {
      throw new ValidationError("invite_method must be at most 200 characters");
    }
  }
  const inviteMethod =
    rawInvite === undefined || rawInvite === null || String(rawInvite).trim() === ""
      ? null
      : String(rawInvite).trim();

  const rawNotified = body.notified_at ?? existing?.notified_at;
  const notifiedAt =
    rawNotified === undefined || rawNotified === null || rawNotified === ""
      ? null
      : parseIsoDate(rawNotified, "notified_at");

  return {
    consultation_type: consultationType,
    title: rawTitle.trim(),
    description,
    opens_at: opensAt,
    closes_at: closesAt,
    representative_involved: representative ? 1 : 0,
    representative_name: representativeName,
    representative_role: representativeRole,
    representative_involved_at: representativeInvolvedAt,
    invite_method: inviteMethod,
    notified_at: notifiedAt,
  };
}

async function listConsultations(request: Request, env: Env): Promise<Response> {
  const owner = await requireBusinessOwner(request, env);
  if (isResponse(owner)) return owner;
  const consultations = await listConsultationsByBusiness(env.DB, owner.business.id);
  return jsonResponse({ consultations });
}

async function createConsultationRoute(request: Request, env: Env): Promise<Response> {
  const owner = await requireBusinessOwner(request, env);
  if (isResponse(owner)) return owner;
  try {
    const body = await parseJsonBody(request);
    const input = validateConsultationInput(body);
    const consultation = await createConsultation(
      env.DB,
      owner.business.id,
      input,
      new Date().toISOString(),
      owner.business.worker_count,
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
  const owner = await requireBusinessOwner(request, env);
  if (isResponse(owner)) return owner;
  const consultation = await getConsultationForBusiness(env.DB, id, owner.business.id);
  if (!consultation) return errorResponse("Consultation not found", "NOT_FOUND", 404);
  const aggregate = await getSubmissionAggregate(env.DB, id);
  const eligible = consultation.eligible_worker_count;
  return jsonResponse({
    ...consultation,
    submission_count: aggregate.total,
    response_rate:
      eligible && eligible > 0 ? Math.round((aggregate.total / eligible) * 100) / 100 : null,
  });
}

async function updateConsultationRoute(request: Request, env: Env, id: string): Promise<Response> {
  const owner = await requireBusinessOwner(request, env);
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
        representative_name: input.representative_name,
        representative_role: input.representative_role,
        representative_involved_at: input.representative_involved_at,
        invite_method: input.invite_method,
        notified_at: input.notified_at,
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
  const owner = await requireBusinessOwner(request, env);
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
  const owner = await requireBusinessOwner(request, env);
  if (isResponse(owner)) return owner;
  const consultation = await getConsultationForBusiness(env.DB, id, owner.business.id);
  if (!consultation) return errorResponse("Consultation not found", "NOT_FOUND", 404);

  const aggregate = await getSubmissionAggregate(env.DB, id);
  return jsonResponse({
    total: aggregate.total,
    k_min: K_MIN,
    meets_disclosure_threshold: aggregate.total >= K_MIN,
    note: "Individual responses are never shown. Themes and agreement are produced in the anonymised summary.",
  });
}

async function publicConsultation(env: Env, id: string): Promise<Response> {
  const consultation = await getConsultationById(env.DB, id);
  if (!consultation) return errorResponse("Consultation not found", "NOT_FOUND", 404);
  const business = await getBusinessById(env.DB, consultation.business_id);

  const summary = await getSummaryByConsultationId(env.DB, id);
  const outcomesVisible = Boolean(consultation.outcomes_published_at || summary?.published_at);
  const outcomeMap = outcomesVisible ? await listThemeOutcomes(env.DB, id) : {};
  const themeOutcomes = THEMES.filter((theme) => outcomeMap[theme.id]).map((theme) => ({
    theme: theme.id,
    label: theme.label,
    response_text: outcomeMap[theme.id],
  }));

  return jsonResponse({
    id: consultation.id,
    title: consultation.title,
    description: consultation.description,
    opens_at: consultation.opens_at,
    closes_at: consultation.closes_at,
    status: consultation.status,
    business_name: business?.name ?? null,
    theme_outcomes: themeOutcomes,
  });
}

function parseThemes(record: ConsultationSummaryRecord): ThemeResult[] {
  try {
    const parsed = JSON.parse(record.themes_json ?? "[]");
    return Array.isArray(parsed) ? (parsed as ThemeResult[]) : [];
  } catch {
    return [];
  }
}

/** Public shape: only themes that met the k-anonymity threshold. */
function publicSummaryView(
  record: ConsultationSummaryRecord,
  outcomes: Record<string, string> = {},
): Record<string, unknown> {
  const included = parseThemes(record).filter((theme) => theme.included);
  const includedIds = new Set(included.map((theme) => theme.theme));
  const visibleOutcomes: Record<string, string> = {};
  for (const [theme, text] of Object.entries(outcomes)) {
    if (includedIds.has(theme)) visibleOutcomes[theme] = text;
  }
  return {
    summary_text: record.summary_text,
    themes: included.map((theme) => ({
      theme: theme.theme,
      label: theme.label,
      responses: theme.responses,
      agree: theme.agree,
      disagree: theme.disagree,
      neutral: theme.neutral,
    })),
    theme_outcomes: visibleOutcomes,
    agreement_areas: record.agreement_areas,
    disagreement_areas: record.disagreement_areas,
    published_at: record.published_at,
  };
}

/** Employer shape: included themes only (still no raw feedback text). */
function ownerSummaryView(
  record: ConsultationSummaryRecord,
  outcomes: Record<string, string> = {},
  outcomesPublishedAt: string | null = null,
): Record<string, unknown> {
  const allThemes = parseThemes(record);
  return {
    id: record.id,
    consultation_id: record.consultation_id,
    summary_text: record.summary_text,
    themes: allThemes.filter((theme) => theme.included),
    theme_outcomes: outcomes,
    outcomes_published_at: outcomesPublishedAt,
    suppressed_themes: allThemes.filter((theme) => !theme.included).length,
    agreement_areas: record.agreement_areas,
    disagreement_areas: record.disagreement_areas,
    published: record.published_at !== null,
    published_at: record.published_at,
    created_at: record.created_at,
  };
}

type SummaryAccess = { summary: ConsultationSummaryRecord; isOwner: boolean } | Response;

/**
 * Owners (valid Bearer token) see their summary before publication.
 * Anonymous visitors see it only once published; otherwise it is hidden
 * behind a 404 so unpublished work is not disclosed.
 */
async function resolveSummaryAccess(
  request: Request,
  env: Env,
  id: string,
): Promise<SummaryAccess> {
  const token = extractBearerToken(request);
  let isOwner = false;

  if (token) {
    const auth = await requireAuth(request, env);
    if (isResponse(auth)) return auth;
    const business = await getBusinessByUserId(env.DB, auth.user.id);
    const consultation = business
      ? await getConsultationForBusiness(env.DB, id, business.id)
      : null;
    if (!consultation) return errorResponse("Consultation not found", "NOT_FOUND", 404);
    isOwner = true;
  }

  const summary = await getSummaryByConsultationId(env.DB, id);
  if (!summary) return errorResponse("Summary not found", "NOT_FOUND", 404);
  if (!isOwner && !summary.published_at) {
    return errorResponse("Summary not found", "NOT_FOUND", 404);
  }
  return { summary, isOwner };
}

async function getSummaryRoute(request: Request, env: Env, id: string): Promise<Response> {
  const access = await resolveSummaryAccess(request, env, id);
  if (isResponse(access)) return access;
  const outcomes = await listThemeOutcomes(env.DB, id);
  if (!access.isOwner) {
    return jsonResponse(publicSummaryView(access.summary, outcomes));
  }
  const consultation = await getConsultationById(env.DB, id);
  return jsonResponse(
    ownerSummaryView(access.summary, outcomes, consultation?.outcomes_published_at ?? null),
  );
}

async function downloadSummaryRoute(request: Request, env: Env, id: string): Promise<Response> {
  const access = await resolveSummaryAccess(request, env, id);
  if (isResponse(access)) return access;
  const filename = `tip-policy-summary-${id.slice(0, 8)}.txt`;
  return new Response(access.summary.summary_text, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

async function generateSummaryRoute(request: Request, env: Env, id: string): Promise<Response> {
  const owner = await requireBusinessOwner(request, env);
  if (isResponse(owner)) return owner;
  const consultation = await getConsultationForBusiness(env.DB, id, owner.business.id);
  if (!consultation) return errorResponse("Consultation not found", "NOT_FOUND", 404);

  const existing = await getSummaryByConsultationId(env.DB, id);
  if (existing?.published_at) {
    return errorResponse("The published summary cannot be regenerated", "SUMMARY_PUBLISHED", 409);
  }
  if (consultation.status === "open") {
    return errorResponse(
      "Close the consultation before generating its summary",
      "CONSULTATION_OPEN",
      409,
    );
  }

  const responses = await getSubmissionTexts(env.DB, id);
  if (responses.length < K_MIN) {
    return errorResponse(
      `At least ${K_MIN} responses are needed before a summary can be generated (received ${responses.length})`,
      "NOT_ENOUGH_RESPONSES",
      400,
    );
  }

  const result = generateSummary(responses);
  const now = new Date().toISOString();
  await upsertSummary(
    env.DB,
    id,
    result.summaryText,
    JSON.stringify(result.themes),
    result.agreementAreas.join("; "),
    result.disagreementAreas.join("; "),
    now,
  );

  const saved = await getSummaryByConsultationId(env.DB, id);
  const outcomes = await listThemeOutcomes(env.DB, id);
  return jsonResponse(
    ownerSummaryView(saved!, outcomes, consultation.outcomes_published_at),
    existing ? 200 : 201,
  );
}

async function updateSummaryRoute(request: Request, env: Env, id: string): Promise<Response> {
  const owner = await requireBusinessOwner(request, env);
  if (isResponse(owner)) return owner;
  const consultation = await getConsultationForBusiness(env.DB, id, owner.business.id);
  if (!consultation) return errorResponse("Consultation not found", "NOT_FOUND", 404);

  const existing = await getSummaryByConsultationId(env.DB, id);
  if (!existing) return errorResponse("Summary not found", "NOT_FOUND", 404);
  if (existing.published_at) {
    return errorResponse("The published summary cannot be edited", "SUMMARY_PUBLISHED", 409);
  }

  try {
    const body = await parseJsonBody(request);
    if (typeof body.summary_text !== "string") {
      throw new ValidationError("summary_text is required");
    }
    const text = body.summary_text.trim();
    if (text.length === 0 || text.length > 10_000) {
      throw new ValidationError("summary_text must be between 1 and 10000 characters");
    }
    await updateSummaryText(env.DB, id, text);
    const saved = await getSummaryByConsultationId(env.DB, id);
    const outcomes = await listThemeOutcomes(env.DB, id);
    return jsonResponse(ownerSummaryView(saved!, outcomes, consultation.outcomes_published_at));
  } catch (error) {
    if (error instanceof ValidationError) {
      return errorResponse(error.message, "VALIDATION_ERROR", 400);
    }
    throw error;
  }
}

/** Owner-only read of saved theme outcomes (works before any summary exists). */
async function getThemeOutcomesRoute(request: Request, env: Env, id: string): Promise<Response> {
  const owner = await requireBusinessOwner(request, env);
  if (isResponse(owner)) return owner;
  const consultation = await getConsultationForBusiness(env.DB, id, owner.business.id);
  if (!consultation) return errorResponse("Consultation not found", "NOT_FOUND", 404);
  const outcomes = await listThemeOutcomes(env.DB, id);
  return jsonResponse({
    consultation_id: id,
    theme_outcomes: outcomes,
    outcomes_published_at: consultation.outcomes_published_at,
  });
}

/** Publishes owner responses to staff (works with or without a summary). Once only. */
async function publishThemeOutcomesRoute(request: Request, env: Env, id: string): Promise<Response> {
  const owner = await requireBusinessOwner(request, env);
  if (isResponse(owner)) return owner;
  const consultation = await getConsultationForBusiness(env.DB, id, owner.business.id);
  if (!consultation) return errorResponse("Consultation not found", "NOT_FOUND", 404);
  const now = new Date().toISOString();
  const published = await publishThemeOutcomes(env.DB, id, now);
  if (!published) {
    return errorResponse("Responses have already been published to staff", "OUTCOMES_PUBLISHED", 409);
  }
  return jsonResponse({ published: true, outcomes_published_at: now });
}

/**
 * Owner-written response and outcome for one theme point. Editable until the
 * summary is published, then frozen and visible to staff in the public view.
 * An empty response_text deletes the outcome.
 */
async function updateThemeOutcomeRoute(request: Request, env: Env, id: string): Promise<Response> {
  const owner = await requireBusinessOwner(request, env);
  if (isResponse(owner)) return owner;
  const consultation = await getConsultationForBusiness(env.DB, id, owner.business.id);
  if (!consultation) return errorResponse("Consultation not found", "NOT_FOUND", 404);
  if (consultation.outcomes_published_at) {
    return errorResponse(
      "Responses have been published to staff and cannot be changed",
      "OUTCOMES_PUBLISHED",
      409,
    );
  }

  const summary = await getSummaryByConsultationId(env.DB, id);
  if (summary?.published_at) {
    return errorResponse("The published summary cannot be edited", "SUMMARY_PUBLISHED", 409);
  }

  try {
    const body = await parseJsonBody(request);
    const theme = body.theme;
    if (typeof theme !== "string" || !THEME_IDS.has(theme)) {
      throw new ValidationError("theme must be a recognised consultation theme");
    }
    if (typeof body.response_text !== "string" || body.response_text.length > MAX_OUTCOME_LENGTH) {
      throw new ValidationError(`response_text must be at most ${MAX_OUTCOME_LENGTH} characters`);
    }
    const text = body.response_text.trim();
    const now = new Date().toISOString();
    if (text === "") {
      await deleteThemeOutcome(env.DB, id, theme);
    } else {
      await upsertThemeOutcome(env.DB, id, theme, text, now);
    }
    const outcomes = await listThemeOutcomes(env.DB, id);
    return jsonResponse(
      summary
        ? ownerSummaryView(summary, outcomes, consultation.outcomes_published_at)
        : {
            consultation_id: id,
            theme_outcomes: outcomes,
            outcomes_published_at: consultation.outcomes_published_at,
          },
    );
  } catch (error) {
    if (error instanceof ValidationError) {
      return errorResponse(error.message, "VALIDATION_ERROR", 400);
    }
    throw error;
  }
}

async function publishSummaryRoute(request: Request, env: Env, id: string): Promise<Response> {
  const owner = await requireBusinessOwner(request, env);
  if (isResponse(owner)) return owner;
  const consultation = await getConsultationForBusiness(env.DB, id, owner.business.id);
  if (!consultation) return errorResponse("Consultation not found", "NOT_FOUND", 404);

  if (consultation.status === "open") {
    return errorResponse(
      "Close the consultation before publishing its summary",
      "CONSULTATION_OPEN",
      409,
    );
  }

  const now = new Date().toISOString();
  const published = await publishSummary(env.DB, id, now);
  if (!published) {
    return errorResponse("Summary not found or already published", "SUMMARY_NOT_PUBLISHABLE", 409);
  }
  await markConsultationPublished(env.DB, id, owner.business.id, now);
  await publishThemeOutcomes(env.DB, id, now);
  return jsonResponse({ published: true, published_at: now });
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

  let feedbackText: string;
  let turnstileToken: string;
  let respondentToken: unknown;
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
    respondentToken = body.respondent_token;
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
  if (
    typeof respondentToken !== "string" ||
    respondentToken.length < 8 ||
    respondentToken.length > 256
  ) {
    return errorResponse("respondent_token is required", "VALIDATION_ERROR", 400);
  }

  const limited = checkRateLimit(`consult:${consultation.id}:${ip}`, 60, 60 * 60 * 1000);
  if (limited) return limited;

  const now = new Date(nowMs).toISOString();
  const submissionHash = await sha256Hex(`${respondentToken}|${consultation.id}`);
  const inserted = await insertSubmissionIfNew(env.DB, consultation.id, submissionHash, feedbackText, now);
  if (!inserted) {
    return errorResponse(
      "A response from this browser was already recorded for this consultation",
      "DUPLICATE_SUBMISSION",
      409,
    );
  }

  return jsonResponse({ submitted: true }, 201);
}

