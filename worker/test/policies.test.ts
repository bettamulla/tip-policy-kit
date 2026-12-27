import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { addYearsUtc } from "../src/lib/dates";
import { renderPdf } from "../src/lib/pdf";
import type { Env } from "../src/index";

const typedEnv = env as unknown as Env;
const API = "https://example.com";

interface Policy {
  id: string;
  version: number;
  status: string;
  content: string;
  policy_type: string;
  finalised_at: string | null;
  next_review_date: string | null;
}

async function registerOwner(email = "policy-owner@example.co.uk"): Promise<string> {
  const response = await SELF.fetch(`${API}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "policy-password-123" }),
  });
  return ((await response.json()) as { token: string }).token;
}

async function seedBusiness(token: string, name = "Policy Café"): Promise<void> {
  const response = await SELF.fetch(`${API}/api/business`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      name,
      business_type: "cafe",
      workplace_location: "Bath, England",
      jurisdiction: "England",
      worker_count: 10,
      tipping_arrangements: {
        card_tips: "Shared equally among all staff",
        distribution: "Paid with monthly wages",
      },
    }),
  });
  expect(response.status).toBe(200);
  const business = (await response.json()) as { id: string };
  await typedEnv.DB.prepare(
    "INSERT INTO payments (id, business_id, stripe_session_id, stripe_payment_intent, amount, currency, status, created_at) VALUES (?, ?, ?, NULL, 2900, 'gbp', 'confirmed', ?)",
  )
    .bind(crypto.randomUUID(), business.id, `cs_test_${crypto.randomUUID()}`, new Date().toISOString())
    .run();
}

function auth(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

async function createPolicy(token: string, body: Record<string, unknown>): Promise<Response> {
  return SELF.fetch(`${API}/api/policies`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...auth(token) },
    body: JSON.stringify(body),
  });
}

beforeEach(async () => {
  await typedEnv.DB.batch([
    typedEnv.DB.prepare("DELETE FROM review_reminders"),
    typedEnv.DB.prepare("DELETE FROM policies"),
    typedEnv.DB.prepare("DELETE FROM consultation_summaries"),
    typedEnv.DB.prepare("DELETE FROM consultation_submissions"),
    typedEnv.DB.prepare("DELETE FROM consultation_theme_outcomes"),
    typedEnv.DB.prepare("DELETE FROM consultations"),
    typedEnv.DB.prepare("DELETE FROM password_reset_tokens"),
    typedEnv.DB.prepare("DELETE FROM sessions"),
    typedEnv.DB.prepare("DELETE FROM payments"),
    typedEnv.DB.prepare("DELETE FROM businesses"),
    typedEnv.DB.prepare("DELETE FROM users"),
  ]);
});

describe("policy generation", () => {
  it("requires authentication and a business profile", async () => {
    expect((await SELF.fetch(`${API}/api/policies`)).status).toBe(401);
    const token = await registerOwner();
    const response = await createPolicy(token, { policy_type: "proposed" });
    expect(response.status).toBe(400);
  });

  it("generates an editable proposed policy from the business profile", async () => {
    const token = await registerOwner();
    await seedBusiness(token);

    const response = await createPolicy(token, { policy_type: "proposed" });
    expect(response.status).toBe(201);
    const policy = (await response.json()) as Policy;
    expect(policy).toMatchObject({ version: 1, status: "draft", policy_type: "proposed" });

    expect(policy.content).toContain("Policy Café");
    expect(policy.content).toContain("Proposed policy");
    expect(policy.content).toContain("Shared equally among all staff");
    expect(policy.content).toContain("Paid with monthly wages");
    expect(policy.content).toMatch(/not legal advice/i);
    expect(policy.content).toMatch(/does not guarantee compliance/i);
    expect(policy.content).toMatch(/three years/i);
    expect(policy.content).toMatch(/No consultation is linked/i);
  });

  it("keeps version history instead of overwriting", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const first = (await (await createPolicy(token, { policy_type: "proposed" })).json()) as Policy;
    const second = (await (await createPolicy(token, { policy_type: "proposed" })).json()) as Policy;
    expect(second.version).toBe(first.version + 1);
    expect(second.id).not.toBe(first.id);

    const list = await SELF.fetch(`${API}/api/policies`, { headers: auth(token) });
    const body = (await list.json()) as { policies: Policy[] };
    expect(body.policies).toHaveLength(2);
  });

  it("includes consultation outcomes from a linked summary", async () => {
    const token = await registerOwner();
    await seedBusiness(token);

    const consultationResponse = await SELF.fetch(`${API}/api/consultations`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...auth(token) },
      body: JSON.stringify({
        consultation_type: "proposed_policy",
        title: "Policy consultation",
        opens_at: new Date(Date.now() - 60_000).toISOString(),
        closes_at: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    });
    const consultation = (await consultationResponse.json()) as { id: string };

    const texts = [
      "I disagree with how tips are split. The share is unfair.",
      "The distribution is not fair and I am worried.",
      "I prefer an equal share of the pooled tips.",
      "Please share them more equally; I support this.",
      "Happy with the split.",
    ];
    for (const text of texts) {
      await typedEnv.DB.prepare(
        "INSERT INTO consultation_submissions (id, consultation_id, submission_hash, feedback_text, themes, created_at) VALUES (?, ?, ?, ?, NULL, ?)",
      )
        .bind(crypto.randomUUID(), consultation.id, crypto.randomUUID(), text, new Date().toISOString())
        .run();
    }
    const closed = await SELF.fetch(`${API}/api/consultations/${consultation.id}/close`, {
      method: "POST",
      headers: auth(token),
    });
    expect(closed.status).toBe(200);

    const generated = await SELF.fetch(
      `${API}/api/consultations/${consultation.id}/summary/generate`,
      { method: "POST", headers: auth(token) },
    );
    expect(generated.status).toBe(201);

    const response = await createPolicy(token, {
      policy_type: "revised",
      consultation_id: consultation.id,
    });
    expect(response.status).toBe(201);
    const policy = (await response.json()) as Policy;
    expect(policy.content).toContain("How tips are shared");
    expect(policy.content).toMatch(/Agreement was most common on/i);

    const otherToken = await registerOwner("other-policy@example.co.uk");
    await seedBusiness(otherToken, "Other Pub");
    const foreign = await createPolicy(otherToken, {
      policy_type: "revised",
      consultation_id: consultation.id,
    });
    expect(foreign.status).toBe(404);
  });

  it("includes invitation, cohort and representative evidence in the document", async () => {
    const token = await registerOwner();
    await seedBusiness(token);

    const consultationResponse = await SELF.fetch(`${API}/api/consultations`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...auth(token) },
      body: JSON.stringify({
        consultation_type: "proposed_policy",
        title: "Evidence consultation",
        opens_at: new Date(Date.now() - 60_000).toISOString(),
        closes_at: new Date(Date.now() + 86_400_000).toISOString(),
        invite_method: "Staff meeting and noticeboard",
        notified_at: "2026-12-01",
        representative_involved: true,
        representative_name: "Sam Lee",
        representative_role: "Staff representative",
        representative_involved_at: "2026-11-20",
      }),
    });
    expect(consultationResponse.status).toBe(201);
    const consultation = (await consultationResponse.json()) as { id: string };

    const texts = [
      "I disagree with how tips are split. The share is unfair.",
      "The distribution is not fair and I am worried.",
      "I prefer an equal share of the pooled tips.",
      "Please share them more equally; I support this.",
      "Happy with the split.",
    ];
    for (const text of texts) {
      await typedEnv.DB.prepare(
        "INSERT INTO consultation_submissions (id, consultation_id, submission_hash, feedback_text, themes, created_at) VALUES (?, ?, ?, ?, NULL, ?)",
      )
        .bind(crypto.randomUUID(), consultation.id, crypto.randomUUID(), text, new Date().toISOString())
        .run();
    }
    expect(
      (
        await SELF.fetch(`${API}/api/consultations/${consultation.id}/close`, {
          method: "POST",
          headers: auth(token),
        })
      ).status,
    ).toBe(200);
    const generated = await SELF.fetch(
      `${API}/api/consultations/${consultation.id}/summary/generate`,
      { method: "POST", headers: auth(token) },
    );
    expect(generated.status).toBe(201);

    const outcomePut = await SELF.fetch(`${API}/api/consultations/${consultation.id}/summary/outcomes`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(token) },
      body: JSON.stringify({
        theme: "distribution",
        response_text: "We will keep the pool but weight shares by hours worked.",
      }),
    });
    expect(outcomePut.status).toBe(200);

    const timingPut = await SELF.fetch(`${API}/api/consultations/${consultation.id}/summary/outcomes`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(token) },
      body: JSON.stringify({
        theme: "timing",
        response_text: "Tips will continue to be paid with monthly wages.",
      }),
    });
    expect(timingPut.status).toBe(200);

    const response = await createPolicy(token, {
      policy_type: "revised",
      consultation_id: consultation.id,
    });
    expect(response.status).toBe(201);
    const policy = (await response.json()) as Policy;
    expect(policy.content).toContain("Staff meeting and noticeboard");
    expect(policy.content).toContain("2026-12-01");
    expect(policy.content).toContain("10 eligible workers");
    expect(policy.content).toContain("responses received: 5");
    expect(policy.content).toContain("50% response rate");
    expect(policy.content).toContain("Sam Lee");
    expect(policy.content).toContain("Staff representative");
    expect(policy.content).toContain("2026-11-20");
    expect(policy.content).toContain("Owner response and outcome by theme:");
    expect(policy.content).toContain("We will keep the pool but weight shares by hours worked.");
    expect(policy.content).toContain("Tips will continue to be paid with monthly wages.");

    const md = await SELF.fetch(`${API}/api/policies/${policy.id}/download?format=md`, {
      headers: auth(token),
    });
    expect(md.status).toBe(200);
    const mdText = await md.text();
    expect(mdText).toContain("Sam Lee");
    expect(mdText).toContain("weight shares by hours worked");
  });

  it("includes saved theme responses without a summary and collapses line breaks", async () => {
    const token = await registerOwner();
    await seedBusiness(token);

    const consultationResponse = await SELF.fetch(`${API}/api/consultations`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...auth(token) },
      body: JSON.stringify({
        consultation_type: "proposed_policy",
        title: "No-summary consultation",
        opens_at: new Date(Date.now() - 60_000).toISOString(),
        closes_at: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    });
    expect(consultationResponse.status).toBe(201);
    const consultation = (await consultationResponse.json()) as { id: string };

    const put = await SELF.fetch(`${API}/api/consultations/${consultation.id}/summary/outcomes`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(token) },
      body: JSON.stringify({
        theme: "timing",
        response_text: "Paid monthly from January.\n## Forged heading\nSecond line  with   spaces.",
      }),
    });
    expect(put.status).toBe(200);

    const response = await createPolicy(token, {
      policy_type: "revised",
      consultation_id: consultation.id,
    });
    expect(response.status).toBe(201);
    const policy = (await response.json()) as Policy;
    expect(policy.content).toContain(
      "When tips are paid: Paid monthly from January. ## Forged heading Second line with spaces.",
    );
    expect(policy.content).not.toContain("\n## Forged");
    expect(policy.content).not.toContain("0 responses");
  });

  it("validates policy_type", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    for (const type of ["nonsense", 42, undefined]) {
      const response = await createPolicy(token, { policy_type: type });
      expect(response.status).toBe(400);
    }
  });
});

describe("policy management", () => {
  async function createDraft(token: string): Promise<Policy> {
    const response = await createPolicy(token, { policy_type: "proposed" });
    return (await response.json()) as Policy;
  }

  it("reads and edits only within the owning business (IDOR)", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const policy = await createDraft(token);

    const get = await SELF.fetch(`${API}/api/policies/${policy.id}`, { headers: auth(token) });
    expect(get.status).toBe(200);

    const otherToken = await registerOwner("intruder@example.co.uk");
    await seedBusiness(otherToken, "Intruder Bar");
    expect((await SELF.fetch(`${API}/api/policies/${policy.id}`, { headers: auth(otherToken) })).status).toBe(404);
    expect(
      (
        await SELF.fetch(`${API}/api/policies/${policy.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", ...auth(otherToken) },
          body: JSON.stringify({ content: "# Hijacked" }),
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await SELF.fetch(`${API}/api/policies/${policy.id}/finalise`, {
          method: "POST",
          headers: auth(otherToken),
        })
      ).status,
    ).toBe(404);
  });

  it("updates draft content and validates it", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const policy = await createDraft(token);

    const update = await SELF.fetch(`${API}/api/policies/${policy.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(token) },
      body: JSON.stringify({ content: "# Edited policy" }),
    });
    expect(update.status).toBe(200);
    expect(await update.json()).toMatchObject({ content: "# Edited policy" });

    for (const body of [{ content: "  " }, {}, { content: "x".repeat(50_001) }]) {
      const response = await SELF.fetch(`${API}/api/policies/${policy.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...auth(token) },
        body: JSON.stringify(body),
      });
      expect(response.status).toBe(400);
    }
  });

  it("finalises once and sets the review date three years from finalisation", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const policy = await createDraft(token);

    const finalise = await SELF.fetch(`${API}/api/policies/${policy.id}/finalise`, {
      method: "POST",
      headers: auth(token),
    });
    expect(finalise.status).toBe(200);
    const final = (await finalise.json()) as Policy;
    expect(final.status).toBe("final");
    expect(final.finalised_at).toBeTruthy();
    expect(final.next_review_date).toBe(addYearsUtc(final.finalised_at!, 3));

    const again = await SELF.fetch(`${API}/api/policies/${policy.id}/finalise`, {
      method: "POST",
      headers: auth(token),
    });
    expect(again.status).toBe(409);

    const edit = await SELF.fetch(`${API}/api/policies/${policy.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(token) },
      body: JSON.stringify({ content: "# Late edit" }),
    });
    expect(edit.status).toBe(409);
  });
});

describe("document export", () => {
  it("downloads a valid PDF with correct xref offsets", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const policy = (await (await createPolicy(token, { policy_type: "final" })).json()) as Policy;

    const response = await SELF.fetch(`${API}/api/policies/${policy.id}/download`, {
      headers: auth(token),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Content-Disposition")).toContain(".pdf");

    const pdf = await response.text();
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(pdf).toContain("/BaseFont /Helvetica");
    expect(pdf).toContain("Tipping policy");

    const startxref = Number(/startxref\n(\d+)\n%%EOF/.exec(pdf)![1]);
    expect(pdf.slice(startxref, startxref + 4)).toBe("xref");

    const xrefBlock = pdf.slice(startxref).split("\n");
    const count = Number(xrefBlock[1]!.split(" ")[1]);
    for (let id = 1; id < count; id += 1) {
      const offset = Number(xrefBlock[2 + id]!.slice(0, 10));
      expect(pdf.slice(offset).startsWith(`${id} 0 obj`), `object ${id} offset`).toBe(true);
    }
  });

  it("downloads markdown on request and rejects unknown formats", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const policy = (await (await createPolicy(token, { policy_type: "proposed" })).json()) as Policy;

    const md = await SELF.fetch(`${API}/api/policies/${policy.id}/download?format=md`, {
      headers: auth(token),
    });
    expect(md.status).toBe(200);
    expect(md.headers.get("Content-Type")).toContain("text/markdown");
    expect(await md.text()).toContain("Tipping policy");

    const bad = await SELF.fetch(`${API}/api/policies/${policy.id}/download?format=docx`, {
      headers: auth(token),
    });
    expect(bad.status).toBe(400);
  });

  it("requires ownership to download", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const policy = (await (await createPolicy(token, { policy_type: "proposed" })).json()) as Policy;
    expect((await SELF.fetch(`${API}/api/policies/${policy.id}/download`)).status).toBe(401);
  });
});

describe("pdf utility", () => {
  it("clamps 29 February when the target year is not a leap year", () => {
    expect(addYearsUtc("2028-02-29T10:00:00.000Z", 3)).toBe("2031-02-28T10:00:00.000Z");
    expect(addYearsUtc("2027-01-15T00:00:00.000Z", 3)).toBe("2030-01-15T00:00:00.000Z");
  });

  it("paginates long documents", () => {
    const long = Array.from({ length: 120 }, (_, index) => `Line ${index}`).join("\n\n");
    const pdf = renderPdf(long, "Long document");
    expect(pdf).toMatch(/\/Count (\d+)/);
    const count = Number(/\/Count (\d+)/.exec(pdf)![1]);
    expect(count).toBeGreaterThan(1);
  });

  it("transliterates non-ASCII text instead of breaking byte offsets", () => {
    const pdf = renderPdf("# Café £29 — “quoted”\n\nBody text.", "Title");
    expect(pdf).toContain("Cafe GBP 29 - \"quoted\"");
    expect(pdf).not.toMatch(/[^\x00-\x7F]/);
  });

  function pageStreams(pdf: string): string[] {
    return [...pdf.matchAll(/stream\n([\s\S]*?)\nendstream/g)].map((match) => match[1]!);
  }

  it("keeps headings with the text that follows them", () => {
    const filler = Array.from({ length: 47 }, () => "Filler line.").join("\n");
    const rest = Array.from({ length: 47 }, (_, i) => `Following line ${i}.`).join("\n");
    const pdf = renderPdf(`${filler}\n# Section heading\n${rest}`, "T");
    const streams = pageStreams(pdf);
    expect(streams.length).toBeGreaterThanOrEqual(2);
    expect(streams[0]).not.toContain("(Section heading)");
    expect(streams[1]).toContain("(Section heading)");
    expect(streams[1]).toContain("(Following line 0.)");
  });

  it("spreads two-page documents evenly with wider leading", () => {
    const doc = Array.from({ length: 60 }, (_, i) => `Body line ${i}.`).join("\n");
    const pdf = renderPdf(doc, "T");
    const streams = pageStreams(pdf);
    expect(streams).toHaveLength(2);
    const countLines = (stream: string) => (stream.match(/Tj/g) ?? []).length;
    expect(countLines(streams[0]!)).toBe(30);
    expect(countLines(streams[1]!)).toBe(30);
    expect(streams[0]).toContain("24 TL");
  });
});
