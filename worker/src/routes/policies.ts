import { addYearsUtc } from "../lib/dates";
import {
  createPolicy,
  deleteUnsentRemindersForPolicy,
  finalisePolicy,
  getConsultationForBusiness,
  getMaxPolicyVersion,
  getPolicyForBusiness,
  getSubmissionAggregate,
  getSummaryByConsultationId,
  listThemeOutcomes,
  listPoliciesByBusiness,
  updatePolicyContent,
  type PolicyRecord,
} from "../lib/db";
import { renderPdf } from "../lib/pdf";
import { createRemindersForFinalisedPolicy } from "../lib/reminders";
import { POLICY_TYPES, renderPolicy, type PolicyType } from "../lib/policy";
import { parseJsonBody, ValidationError } from "../lib/validation";
import { requireBusinessOwner } from "../middleware/business";
import { errorResponse, jsonResponse } from "../middleware/errors";
import { isResponse } from "../middleware/auth";
import type { Env } from "../index";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_CONTENT_LENGTH = 50_000;
const REVIEW_YEARS = 3;

export async function handlePoliciesRequest(request: Request, env: Env): Promise<Response> {
  const segments = new URL(request.url).pathname.split("/").filter(Boolean);
  const rest = segments.slice(2); // after /api/policies

  if (rest.length === 0) {
    if (request.method === "GET") return listPolicies(request, env);
    if (request.method === "POST") return createPolicyRoute(request, env);
    return errorResponse("Method not allowed", "METHOD_NOT_ALLOWED", 405);
  }

  const id = rest[0]!;
  if (!UUID_RE.test(id)) return errorResponse("Policy not found", "NOT_FOUND", 404);

  if (rest.length === 1) {
    if (request.method === "GET") return getPolicy(request, env, id);
    if (request.method === "PUT") return updatePolicy(request, env, id);
    return errorResponse("Method not allowed", "METHOD_NOT_ALLOWED", 405);
  }

  if (rest.length === 2 && rest[1] === "finalise" && request.method === "POST") {
    return finalisePolicyRoute(request, env, id);
  }
  if (rest.length === 2 && rest[1] === "download" && request.method === "GET") {
    return downloadPolicy(request, env, id);
  }
  if (rest.length === 2 && rest[1] === "review" && request.method === "POST") {
    return recordReview(request, env, id);
  }

  return errorResponse("Not found", "NOT_FOUND", 404);
}

function parsePolicyType(value: unknown): PolicyType {
  if (typeof value !== "string" || !POLICY_TYPES.includes(value as PolicyType)) {
    throw new ValidationError("policy_type must be proposed, revised or final");
  }
  return value as PolicyType;
}

async function listPolicies(request: Request, env: Env): Promise<Response> {
  const owner = await requireBusinessOwner(request, env);
  if (isResponse(owner)) return owner;
  const policies = await listPoliciesByBusiness(env.DB, owner.business.id);
  return jsonResponse({ policies });
}

async function createPolicyRoute(request: Request, env: Env): Promise<Response> {
  const owner = await requireBusinessOwner(request, env);
  if (isResponse(owner)) return owner;

  try {
    const body = await parseJsonBody(request);
    const policyType = parsePolicyType(body.policy_type);

    let consultationId: string | null = null;
    let consultation = null;
    let summary = null;
    let responseCount: number | null = null;
    let themeOutcomes: Record<string, string> = {};
    if (body.consultation_id !== undefined && body.consultation_id !== null) {
      if (typeof body.consultation_id !== "string" || !UUID_RE.test(body.consultation_id)) {
        throw new ValidationError("consultation_id must be a consultation UUID");
      }
      consultation = await getConsultationForBusiness(env.DB, body.consultation_id, owner.business.id);
      if (!consultation) return errorResponse("Consultation not found", "NOT_FOUND", 404);
      consultationId = consultation.id;
      summary = await getSummaryByConsultationId(env.DB, consultation.id);
      responseCount = (await getSubmissionAggregate(env.DB, consultation.id)).total;
      themeOutcomes = await listThemeOutcomes(env.DB, consultation.id);
    }

    const now = new Date().toISOString();
    const version = (await getMaxPolicyVersion(env.DB, owner.business.id, policyType)) + 1;
    const content = renderPolicy({
      business: owner.business,
      consultation,
      summary,
      policyType,
      version,
      generatedAt: now,
      responseCount,
      themeOutcomes,
    });

    const policy = await createPolicy(
      env.DB,
      owner.business.id,
      consultationId,
      policyType,
      version,
      content,
      now,
    );
    return jsonResponse(policy, 201);
  } catch (error) {
    if (error instanceof ValidationError) {
      return errorResponse(error.message, "VALIDATION_ERROR", 400);
    }
    throw error;
  }
}

async function getPolicy(request: Request, env: Env, id: string): Promise<Response> {
  const owner = await requireBusinessOwner(request, env);
  if (isResponse(owner)) return owner;
  const policy = await getPolicyForBusiness(env.DB, id, owner.business.id);
  if (!policy) return errorResponse("Policy not found", "NOT_FOUND", 404);
  return jsonResponse(policy);
}

async function updatePolicy(request: Request, env: Env, id: string): Promise<Response> {
  const owner = await requireBusinessOwner(request, env);
  if (isResponse(owner)) return owner;

  const existing = await getPolicyForBusiness(env.DB, id, owner.business.id);
  if (!existing) return errorResponse("Policy not found", "NOT_FOUND", 404);
  if (existing.status !== "draft") {
    return errorResponse("Finalised policies cannot be edited; create a new version", "POLICY_FINALISED", 409);
  }

  try {
    const body = await parseJsonBody(request);
    if (typeof body.content !== "string") {
      throw new ValidationError("content is required");
    }
    const content = body.content;
    if (content.trim().length === 0 || content.length > MAX_CONTENT_LENGTH) {
      throw new ValidationError(`content must be between 1 and ${MAX_CONTENT_LENGTH} characters`);
    }
    const updated = await updatePolicyContent(env.DB, id, owner.business.id, content, new Date().toISOString());
    if (!updated) {
      return errorResponse("Policy could not be updated", "POLICY_FINALISED", 409);
    }
    const saved = await getPolicyForBusiness(env.DB, id, owner.business.id);
    return jsonResponse(saved);
  } catch (error) {
    if (error instanceof ValidationError) {
      return errorResponse(error.message, "VALIDATION_ERROR", 400);
    }
    throw error;
  }
}

async function finalisePolicyRoute(request: Request, env: Env, id: string): Promise<Response> {
  const owner = await requireBusinessOwner(request, env);
  if (isResponse(owner)) return owner;

  const existing = await getPolicyForBusiness(env.DB, id, owner.business.id);
  if (!existing) return errorResponse("Policy not found", "NOT_FOUND", 404);
  if (existing.status !== "draft") {
    return errorResponse("Policy is already finalised", "POLICY_FINALISED", 409);
  }

  const finalisedAt = new Date().toISOString();
  const nextReviewDate = addYearsUtc(finalisedAt, REVIEW_YEARS);
  const done = await finalisePolicy(env.DB, id, owner.business.id, finalisedAt, nextReviewDate);
  if (!done) {
    return errorResponse("Policy could not be finalised", "POLICY_FINALISED", 409);
  }
  await createRemindersForFinalisedPolicy(env.DB, id, nextReviewDate, finalisedAt);
  const saved = await getPolicyForBusiness(env.DB, id, owner.business.id);
  return jsonResponse(saved);
}

/**
 * Records a completed three-year review by creating the next draft version
 * from the finalised policy. The earlier version and its sent reminders are
 * kept as history; unsent reminders for the superseded version are removed.
 */
async function recordReview(request: Request, env: Env, id: string): Promise<Response> {
  const owner = await requireBusinessOwner(request, env);
  if (isResponse(owner)) return owner;

  const existing = await getPolicyForBusiness(env.DB, id, owner.business.id);
  if (!existing) return errorResponse("Policy not found", "NOT_FOUND", 404);
  if (existing.status !== "final") {
    return errorResponse(
      "Only a finalised policy can be reviewed",
      "POLICY_NOT_FINAL",
      409,
    );
  }

  let note: string | null = null;
  try {
    const body = await parseJsonBody(request);
    if (body.note !== undefined && body.note !== null) {
      if (typeof body.note !== "string" || body.note.length > 2000) {
        throw new ValidationError("note must be a string of at most 2000 characters");
      }
      note = body.note.trim() || null;
    }
  } catch (error) {
    if (error instanceof ValidationError) {
      return errorResponse(error.message, "VALIDATION_ERROR", 400);
    }
    throw error;
  }

  const now = new Date().toISOString();
  const version = (await getMaxPolicyVersion(env.DB, owner.business.id, existing.policy_type)) + 1;
  const reviewSection = [
    "",
    "## Review record",
    "",
    `Reviewed on ${now.slice(0, 10)}.${note ? ` ${note}` : ""}`,
    "",
    `This version was created from version ${existing.version} at its three-year review. The earlier version is preserved in your records.`,
    "",
  ].join("\n");

  const policy = await createPolicy(
    env.DB,
    owner.business.id,
    existing.consultation_id,
    existing.policy_type,
    version,
    existing.content + reviewSection,
    now,
  );
  await deleteUnsentRemindersForPolicy(env.DB, existing.id);
  return jsonResponse(policy, 201);
}

function downloadFilename(policy: PolicyRecord, extension: string): string {
  return `tipping-policy-${policy.policy_type}-v${policy.version}.${extension}`;
}

async function downloadPolicy(request: Request, env: Env, id: string): Promise<Response> {
  const owner = await requireBusinessOwner(request, env);
  if (isResponse(owner)) return owner;

  const policy = await getPolicyForBusiness(env.DB, id, owner.business.id);
  if (!policy) return errorResponse("Policy not found", "NOT_FOUND", 404);

  const format = new URL(request.url).searchParams.get("format") ?? "pdf";
  if (format === "md" || format === "txt") {
    return new Response(policy.content, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${downloadFilename(policy, "md")}"`,
        "Cache-Control": "no-store",
      },
    });
  }
  if (format !== "pdf") {
    return errorResponse("format must be pdf or md", "VALIDATION_ERROR", 400);
  }

  const title = `Tipping policy - ${policy.policy_type} - v${policy.version}`;
  const pdf = renderPdf(policy.content, title);
  return new Response(pdf, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${downloadFilename(policy, "pdf")}"`,
      "Cache-Control": "no-store",
    },
  });
}
