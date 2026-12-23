/**
 * Keyword-based anonymised summary engine (MVP; no LLM).
 *
 * Privacy rules:
 * - Raw feedback text is processed in memory and never returned to clients.
 * - A theme is only reported when at least K_MIN responses mention it.
 * - The text summary states counts only; it never quotes or paraphrases an
 *   individual response, so it cannot re-identify a person by wording.
 */

export const K_MIN = 5;

export interface ThemeDefinition {
  id: string;
  label: string;
  keywords: string[];
}

export const THEMES: ThemeDefinition[] = [
  {
    id: "distribution",
    label: "How tips are shared",
    keywords: ["share", "split", "distribut", "equal", "pool", "fair", "percentage", "percent"],
  },
  {
    id: "timing",
    label: "When tips are paid",
    keywords: ["pay", "paid", "month", "week", "wage", "payslip", "when"],
  },
  {
    id: "transparency",
    label: "Clarity and communication",
    keywords: ["clear", "explain", "transparent", "understand", "know", "communicat", "written"],
  },
  {
    id: "service_charge",
    label: "Service charge",
    keywords: ["service charge", "discretionary"],
  },
  {
    id: "card_vs_cash",
    label: "Card, cash and fees",
    keywords: ["card", "cash", "fee", "transaction", "deduct", "commission"],
  },
  {
    id: "roles",
    label: "Roles and eligibility",
    keywords: ["kitchen", "front of house", "back of house", "manager", "supervisor", "agency", "probation", "chef"],
  },
  {
    id: "consultation_process",
    label: "The consultation itself",
    keywords: ["consult", "meeting", "representative", "union", "asked", "deadline", "opportunity"],
  },
];

// "fair" is deliberately absent: it matches inside "unfair".
const AGREE_MARKERS = ["agree", "support", "happy", "good", "prefer", "clear", "thank"];
const DISAGREE_MARKERS = [
  "disagree",
  "unfair",
  "not fair",
  "concern",
  "worried",
  "worry",
  "unhappy",
  "confusing",
  "unclear",
  "shouldn't",
  "should not",
  "against",
];

export type Stance = "agree" | "disagree" | "neutral";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Prefix match on a word start: "distribut" matches "distribution". */
function keywordPattern(keyword: string): RegExp {
  const words = keyword.trim().split(/\s+/).map(escapeRegExp).join("\\s+");
  return new RegExp(`(?:^|[^a-z])${words}`, "i");
}

export function detectThemes(feedback: string): string[] {
  return THEMES.filter((theme) => theme.keywords.some((keyword) => keywordPattern(keyword).test(feedback)))
    .map((theme) => theme.id);
}

export function detectStance(feedback: string): Stance {
  const text = feedback.toLowerCase();
  const agree = AGREE_MARKERS.filter((marker) => text.includes(marker)).length;
  const disagree = DISAGREE_MARKERS.filter((marker) => text.includes(marker)).length;
  if (agree > disagree) return "agree";
  if (disagree > agree) return "disagree";
  return "neutral";
}

export interface ThemeResult {
  theme: string;
  label: string;
  responses: number;
  agree: number;
  disagree: number;
  neutral: number;
  included: boolean;
}

export interface SummaryResult {
  totalResponses: number;
  themes: ThemeResult[];
  agreementAreas: string[];
  disagreementAreas: string[];
  suppressedThemes: number;
  summaryText: string;
}

export function generateSummary(responses: string[]): SummaryResult {
  const totalResponses = responses.length;

  const tallies = new Map<string, { agree: number; disagree: number; neutral: number }>();
  for (const response of responses) {
    const stance = detectStance(response);
    for (const themeId of detectThemes(response)) {
      const tally = tallies.get(themeId) ?? { agree: 0, disagree: 0, neutral: 0 };
      tally[stance] += 1;
      tallies.set(themeId, tally);
    }
  }

  const themes: ThemeResult[] = THEMES.filter((theme) => tallies.has(theme.id)).map((theme) => {
    const tally = tallies.get(theme.id)!;
    const responsesInTheme = tally.agree + tally.disagree + tally.neutral;
    return {
      theme: theme.id,
      label: theme.label,
      responses: responsesInTheme,
      agree: tally.agree,
      disagree: tally.disagree,
      neutral: tally.neutral,
      included: responsesInTheme >= K_MIN,
    };
  });

  const included = themes.filter((theme) => theme.included);
  const suppressedThemes = themes.length - included.length;
  const agreementAreas = included
    .filter((theme) => theme.agree > theme.disagree)
    .map((theme) => theme.label);
  const disagreementAreas = included
    .filter((theme) => theme.disagree > theme.agree)
    .map((theme) => theme.label);

  const lines: string[] = [
    "Anonymised summary of consultation feedback",
    "",
    `Responses received: ${totalResponses}.`,
  ];

  if (included.length === 0) {
    lines.push(
      "",
      `No theme reached the minimum group size of ${K_MIN} responses, so no themes are shown. This protects individuals in small groups.`,
    );
  } else {
    lines.push(
      "",
      `Themes below met the minimum group size of ${K_MIN} responses. Counts overlap where one response covers several themes.`,
      "",
    );
    for (const theme of included) {
      lines.push(
        `${theme.label}: ${theme.responses} responses (${theme.agree} agreeing, ${theme.disagree} disagreeing, ${theme.neutral} neutral).`,
      );
    }
    if (agreementAreas.length > 0) {
      lines.push("", `Agreement was most common on: ${agreementAreas.join("; ")}.`);
    }
    if (disagreementAreas.length > 0) {
      lines.push("", `Concerns were most common on: ${disagreementAreas.join("; ")}.`);
    }
  }

  if (suppressedThemes > 0) {
    lines.push(
      "",
      `${suppressedThemes} theme${suppressedThemes === 1 ? " was" : "s were"} not shown because fewer than ${K_MIN} responses mentioned ${suppressedThemes === 1 ? "it" : "them"}.`,
    );
  }

  lines.push(
    "",
    "This is a count-based summary of the responses received, not a verbatim record. The employer remains responsible for considering all feedback.",
  );

  return {
    totalResponses,
    themes,
    agreementAreas,
    disagreementAreas,
    suppressedThemes,
    summaryText: lines.join("\n"),
  };
}
