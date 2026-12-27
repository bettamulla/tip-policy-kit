import {
  getBusinessByUserId,
  listConsultationsByBusiness,
  listPaymentsByBusiness,
  listPoliciesByBusiness,
  listRemindersByBusiness,
  listSummariesByBusiness,
  listThemeOutcomesByBusiness,
  upsertBusiness,
  type BusinessRecord,
  type ConsultationSummaryRecord,
  type ConsultationWithCount,
  type PaymentRecord,
  type PolicyRecord,
  type ReviewReminderRecord,
  type ThemeOutcomeRecord,
} from "../lib/db";
import { parseJsonBody, validateBusinessInput, ValidationError } from "../lib/validation";
import { renderPdf } from "../lib/pdf";
import { THEMES } from "../lib/summary";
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
    const format = new URL(request.url).searchParams.get("format") ?? "json";
    return exportBusinessData(env, auth.user, format);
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
  format: string,
): Promise<Response> {
  if (format !== "json" && format !== "pdf") {
    return errorResponse("format must be json or pdf", "VALIDATION_ERROR", 400);
  }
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

  if (format === "pdf") {
    const markdown = buildExportReportMarkdown({
      exportedAt: payload.exported_at,
      email: user.email,
      business,
      consultations,
      summaries,
      themeOutcomes,
      policies,
      payments,
      reminders,
    });
    const pdf = renderPdf(markdown, "Vailmoot data export");
    return new Response(pdf, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="tip-policy-kit-export-${payload.exported_at.slice(0, 10)}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  }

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

function oneLine(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function dateOnly(value: string | null | undefined): string {
  return value ? value.slice(0, 10) : "not recorded";
}

function arrangementsText(business: BusinessRecord): string {
  if (!business.tipping_arrangements) return "Not recorded";
  try {
    const parsed = JSON.parse(business.tipping_arrangements) as Record<string, unknown>;
    const parts = Object.entries(parsed)
      .filter(([, value]) => typeof value === "string" && value.trim())
      .map(([key, value]) => `${key.replace(/_/g, " ")}: ${String(value).trim()}`);
    return parts.length > 0 ? parts.join("; ") : "Not recorded";
  } catch {
    return "Not recorded";
  }
}

/**
 * Human-readable PDF version of the JSON portability export. Summarises the
 * same records; full policy texts remain available in the JSON export.
 */
function buildExportReportMarkdown(args: {
  exportedAt: string;
  email: string;
  business: BusinessRecord;
  consultations: ConsultationWithCount[];
  summaries: ConsultationSummaryRecord[];
  themeOutcomes: ThemeOutcomeRecord[];
  policies: PolicyRecord[];
  payments: PaymentRecord[];
  reminders: ReviewReminderRecord[];
}): string {
  const {
    exportedAt,
    email,
    business,
    consultations,
    summaries,
    themeOutcomes,
    policies,
    payments,
    reminders,
  } = args;
  const titleById = new Map(consultations.map((c) => [c.id, c.title]));
  const themeLabel = (id: string) => THEMES.find((theme) => theme.id === id)?.label ?? id;

  const lines: string[] = [
    "# Vailmoot data export",
    "",
    `Exported ${exportedAt.slice(0, 10)} for ${email}. Individual worker consultation responses are not included in this export.`,
    "",
    "## Business profile",
    "",
    `- Name: ${business.name}`,
    `- Type: ${business.business_type.replace(/_/g, " ")}`,
    `- Workplace location: ${business.workplace_location}`,
    `- Jurisdiction: ${business.jurisdiction}`,
    `- Workers recorded: ${business.worker_count}`,
    `- Tipping arrangements: ${arrangementsText(business)}`,
    `- Existing policy status: ${business.existing_policy_status ? business.existing_policy_status.replace(/_/g, " ") : "Not recorded"}`,
    `- Consultation required recorded: ${business.consultation_required ? "Yes" : "No"}`,
    "",
    `## Consultations (${consultations.length})`,
    "",
  ];
  if (consultations.length === 0) lines.push("None recorded.", "");
  for (const c of consultations) {
    const rate =
      c.eligible_worker_count && c.eligible_worker_count > 0
        ? ` (${Math.round((c.submission_count / c.eligible_worker_count) * 100)}% response rate)`
        : "";
    lines.push(
      `### ${oneLine(c.title)}`,
      `- Type: ${c.consultation_type.replace(/_/g, " ")} · Status: ${c.status}`,
      `- Opens ${dateOnly(c.opens_at)} · Closes ${dateOnly(c.closes_at)} · Closed ${dateOnly(c.closed_at)}`,
      `- Cohort: ${c.eligible_worker_count ?? "not recorded"} eligible workers · Responses received: ${c.submission_count}${rate}`,
      `- Invitation: ${c.invite_method ?? "not recorded"} (notified ${dateOnly(c.notified_at)})`,
    );
    if (c.representative_involved) {
      lines.push(
        `- Representative: ${c.representative_name ?? "representatives involved (no details recorded)"}${c.representative_role ? ` (${c.representative_role})` : ""}${c.representative_involved_at ? `, involved from ${dateOnly(c.representative_involved_at)}` : ""}`,
      );
    } else {
      lines.push("- Representative: none recorded");
    }
    if (c.description) lines.push(`- Description: ${oneLine(c.description)}`);
    lines.push("");
  }

  lines.push(`## Consultation summaries (${summaries.length})`, "");
  if (summaries.length === 0) lines.push("None recorded.", "");
  for (const s of summaries) {
    lines.push(`### ${oneLine(titleById.get(s.consultation_id) ?? s.consultation_id)}`, "");
    lines.push(oneLine(s.summary_text), "");
    if (s.agreement_areas) lines.push(`- Agreement areas: ${oneLine(s.agreement_areas)}`);
    if (s.disagreement_areas) lines.push(`- Disagreement areas: ${oneLine(s.disagreement_areas)}`);
    lines.push(`- Published: ${s.published_at ? dateOnly(s.published_at) : "not yet published"}`, "");
  }

  lines.push(`## Owner responses and outcomes (${themeOutcomes.length})`, "");
  if (themeOutcomes.length === 0) lines.push("None recorded.", "");
  for (const o of themeOutcomes) {
    lines.push(
      `- ${oneLine(titleById.get(o.consultation_id) ?? o.consultation_id)} — ${themeLabel(o.theme)}: ${oneLine(o.response_text)}`,
    );
  }
  lines.push("");

  lines.push(`## Policies (${policies.length})`, "");
  if (policies.length === 0) lines.push("None recorded.", "");
  for (const p of policies) {
    lines.push(
      `### ${p.policy_type.replace(/_/g, " ")} v${p.version} — ${p.status}`,
      `- Consultation: ${p.consultation_id ? oneLine(titleById.get(p.consultation_id) ?? p.consultation_id) : "none linked"}`,
      `- Finalised: ${dateOnly(p.finalised_at)} · Next review: ${dateOnly(p.next_review_date)}`,
      "",
    );
  }
  if (policies.length > 0) lines.push("Full policy texts are included in the JSON export.", "");

  lines.push(`## Payments (${payments.length})`, "");
  if (payments.length === 0) lines.push("None recorded.", "");
  for (const p of payments) {
    lines.push(
      `- ${dateOnly(p.created_at)} · ${p.status} · ${p.currency.toUpperCase()} ${(p.amount / 100).toFixed(2)}`,
    );
  }
  lines.push("");

  lines.push(`## Review reminders (${reminders.length})`, "");
  if (reminders.length === 0) lines.push("None recorded.", "");
  for (const r of reminders) {
    lines.push(
      `- ${r.reminder_type}: scheduled ${dateOnly(r.scheduled_at)} · status ${r.status}${r.sent_at ? ` · sent ${dateOnly(r.sent_at)}` : ""}`,
    );
  }
  lines.push("", "End of export.");
  return lines.join("\n");
}
