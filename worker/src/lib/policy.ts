/**
 * Policy template engine. Produces editable markdown drafts from the
 * business profile and (optionally) a consultation summary.
 *
 * The generated document never claims legal compliance and never invents
 * consultation outcomes; it only restates data the business supplied.
 */

import type { BusinessRecord, ConsultationRecord, ConsultationSummaryRecord } from "./db";
import { THEMES } from "./summary";

export type PolicyType = "proposed" | "revised" | "final";

export const POLICY_TYPES: PolicyType[] = ["proposed", "revised", "final"];

const TYPE_LABELS: Record<PolicyType, string> = {
  proposed: "Proposed policy (for consultation)",
  revised: "Revised policy (after consultation)",
  final: "Final policy",
};

const TYPE_INTROS: Record<PolicyType, string> = {
  proposed:
    "This draft sets out the proposed tipping policy. It is shared with workers as part of the consultation before any final decision.",
  revised:
    "This revised draft takes account of the consultation feedback summarised in section 6.",
  final:
    "This is the final tipping policy adopted by the business. It replaces earlier drafts.",
};

const ARRANGEMENT_LABELS: Record<string, string> = {
  card_tips: "Card tips",
  service_charge: "Service charge",
  cash_tips: "Cash tips",
  distribution: "Distribution and payment",
};

function parseArrangements(value: string | null): Record<string, string> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const result: Record<string, string> = {};
    for (const [key, entry] of Object.entries(parsed)) {
      if (typeof entry === "string" && entry.trim()) result[key] = entry.trim();
    }
    return result;
  } catch {
    return {};
  }
}

function businessTypeLabel(value: string): string {
  return value.replace(/_/g, " ");
}

/**
 * Owner-written response/outcome lines for every saved theme response,
 * whether or not a summary exists and whether or not the theme reached the
 * disclosure threshold. No response counts are shown for suppressed themes.
 * Whitespace (including line breaks) is collapsed so saved text cannot
 * forge markdown headings in the generated document.
 */
function themeOutcomeLines(outcomes: Record<string, string> | undefined): string[] {
  if (!outcomes) return [];
  return THEMES.filter((theme) => outcomes[theme.id]?.trim()).map(
    (theme) => `- ${theme.label}: ${outcomes[theme.id]!.replace(/\s+/g, " ").trim()}`,
  );
}

/**
 * Aggregate consultation evidence for section 6: invitation, cohort size,
 * response count/rate, and representative involvement. Counts only — never
 * individual respondents.
 */
function consultationEvidenceLines(
  consultation: ConsultationRecord,
  responseCount: number | null | undefined,
): string[] {
  const lines: string[] = [];
  if (consultation.invite_method || consultation.notified_at) {
    lines.push(
      `- Invitation: ${consultation.invite_method ?? "not recorded"}${consultation.notified_at ? ` (staff notified ${consultation.notified_at.slice(0, 10)})` : ""}.`,
    );
  }
  if (consultation.eligible_worker_count != null) {
    const rate =
      responseCount != null && consultation.eligible_worker_count > 0
        ? ` (${Math.round((responseCount / consultation.eligible_worker_count) * 100)}% response rate)`
        : "";
    lines.push(
      `- Cohort: ${consultation.eligible_worker_count} eligible workers${responseCount != null ? `; responses received: ${responseCount}${rate}` : ""}.`,
    );
  } else if (responseCount != null) {
    lines.push(`- Responses received: ${responseCount}.`);
  }
  if (consultation.representative_involved) {
    const who = consultation.representative_name
      ? `${consultation.representative_name}${consultation.representative_role ? ` (${consultation.representative_role})` : ""}`
      : "staff representatives";
    lines.push(
      `- Representative: ${who}${consultation.representative_involved_at ? `, involved from ${consultation.representative_involved_at.slice(0, 10)}` : ""}.`,
    );
  }
  return lines;
}

export interface PolicyRenderInput {
  business: BusinessRecord;
  consultation: ConsultationRecord | null;
  summary: ConsultationSummaryRecord | null;
  policyType: PolicyType;
  version: number;
  generatedAt: string;
  responseCount?: number | null;
  themeOutcomes?: Record<string, string>;
}

export function renderPolicy(input: PolicyRenderInput): string {
  const { business, consultation, summary, policyType, version } = input;
  const arrangements = parseArrangements(business.tipping_arrangements);
  const generated = input.generatedAt.slice(0, 10);

  const lines: string[] = [
    `# Tipping policy`,
    "",
    `${business.name} | ${TYPE_LABELS[policyType]} | Version ${version} | ${generated}`,
    "",
    "## 1. About this policy",
    "",
    TYPE_INTROS[policyType],
    "",
    `This policy applies to ${business.name}, a ${businessTypeLabel(business.business_type)} business at ${business.workplace_location}, with ${business.worker_count} worker${business.worker_count === 1 ? "" : "s"} recorded. Jurisdiction recorded by the employer: ${business.jurisdiction}.`,
    "",
    "## 2. Tipping arrangements",
    "",
  ];

  const arrangementKeys = Object.keys(arrangements);
  if (arrangementKeys.length === 0) {
    lines.push("The employer has not yet recorded its tipping arrangements in the Vailmoot service.");
  } else {
    for (const key of arrangementKeys) {
      lines.push(`- ${ARRANGEMENT_LABELS[key] ?? key.replace(/_/g, " ")}: ${arrangements[key]}`);
    }
  }

  lines.push(
    "",
    "## 3. Allocation and distribution",
    "",
    arrangements.distribution
      ? `Tips and service payments are shared as described above: ${arrangements.distribution}.`
      : "The employer must describe how tips are allocated and distributed among workers before this policy is finalised.",
    "",
    "- Allocation rules apply consistently to all eligible workers.",
    "- Any change to how tips are shared is a change to this policy and is consulted on first.",
    "",
    "## 4. Payment timing",
    "",
    arrangements.distribution
      ? "Payment timing follows the distribution arrangements recorded in section 2. Workers should be told, in writing, when tips are paid."
      : "The employer must record when tips are paid to workers before this policy is finalised.",
    "",
    "## 5. Responsibilities",
    "",
    "- The employer keeps this written policy up to date, considers worker feedback and decides the final policy.",
    "- Managers apply the policy consistently and answer questions about it.",
    "- Workers can raise concerns through the consultation link or with a representative.",
    "",
    "## 6. Consultation outcomes",
    "",
  );

  if (summary) {
    lines.push(
      `An anonymised summary was prepared from the consultation${consultation ? ` \"${consultation.title}\"` : ""}. It reports grouped themes only, never individual responses.`,
      "",
    );
    if (consultation) {
      lines.push(...consultationEvidenceLines(consultation, input.responseCount));
    }
    const outcomeLines = themeOutcomeLines(input.themeOutcomes);
    if (outcomeLines.length > 0) {
      lines.push("", "Owner response and outcome by theme:", ...outcomeLines);
    }
    if (summary.agreement_areas) {
      lines.push(`- Agreement was most common on: ${summary.agreement_areas}`);
    }
    if (summary.disagreement_areas) {
      lines.push(`- Concerns were most common on: ${summary.disagreement_areas}`);
    }
    if (!summary.agreement_areas && !summary.disagreement_areas) {
      lines.push("- No theme reached the disclosure threshold, or no clear lean was recorded.");
    }
    lines.push(
      "",
      summary.published_at
        ? "The summary has been published and is available to affected workers."
        : "The summary has not yet been published; publishing it is required before workers can read it.",
    );
  } else {
    lines.push(
      consultation
        ? "The consultation is recorded but no summary has been generated yet. Generate and publish the summary before finalising this policy."
        : "No consultation is linked to this policy yet. Consult workers and summarise their feedback before finalising.",
    );
    if (consultation) {
      lines.push(...consultationEvidenceLines(consultation, input.responseCount));
      const outcomeLines = themeOutcomeLines(input.themeOutcomes);
      if (outcomeLines.length > 0) {
        lines.push("", "Owner response and outcome by theme:", ...outcomeLines);
      }
    }
  }

  lines.push(
    "",
    "## 7. Review",
    "",
    "This policy is reviewed at least every three years from the date it is finalised. The next review date is recorded in the Vailmoot service when the policy is finalised, and reminders are sent before it is due.",
    "",
    "## 8. Important notice",
    "",
    "This document was generated with Vailmoot, a documentation tool. It is not legal advice and does not guarantee compliance with the Employment Rights Act 2025 or any other law. The employer remains responsible for carrying out a genuine consultation, considering all feedback and making the final decision. Check current requirements with GOV.UK and Acas guidance, or take qualified advice where the position is uncertain.",
    "",
  );

  if (business.existing_policy_status) {
    lines.push(
      `Existing policy status recorded by the employer: ${business.existing_policy_status.replace(/_/g, " ")}.`,
      "",
    );
  }

  return lines.join("\n");
}
