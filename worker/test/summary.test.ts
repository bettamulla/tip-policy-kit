import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Env } from "../src/index";

const typedEnv = env as unknown as Env;
const API = "https://example.com";

interface Consultation {
  id: string;
}

const RESPONSES = [
  "I disagree with how tips are split. The share for kitchen staff is unfair.",
  "The distribution is not fair and I am worried about the split.",
  "I prefer an equal share of the pooled tips.",
  "Please share the tips more equally; I support this proposal.",
  "Happy with the split, thank you for asking.",
  "When are tips paid? Monthly payment is fine.",
  "I would like clarity on when tips are paid.",
  "Kitchen staff should be included too.",
];

async function registerOwner(email = "summary-owner@example.co.uk"): Promise<string> {
  const response = await SELF.fetch(`${API}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "summary-password-123" }),
  });
  return ((await response.json()) as { token: string }).token;
}

async function seedBusiness(token: string): Promise<void> {
  const response = await SELF.fetch(`${API}/api/business`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      name: "Summary Café",
      business_type: "cafe",
      workplace_location: "York, England",
      jurisdiction: "England",
      worker_count: 9,
    }),
  });
  const business = (await response.json()) as { id: string };
  await typedEnv.DB.prepare(
    "INSERT INTO payments (id, business_id, stripe_session_id, stripe_payment_intent, amount, currency, status, created_at) VALUES (?, ?, ?, NULL, 2900, 'gbp', 'confirmed', ?)",
  )
    .bind(crypto.randomUUID(), business.id, `cs_test_${crypto.randomUUID()}`, new Date().toISOString())
    .run();
}

async function createConsultation(token: string): Promise<Consultation> {
  const now = Date.now();
  const response = await SELF.fetch(`${API}/api/consultations`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      consultation_type: "proposed_policy",
      title: "Tipping policy consultation",
      opens_at: new Date(now - 60_000).toISOString(),
      closes_at: new Date(now + 86_400_000).toISOString(),
    }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as Consultation;
}

async function seedResponses(consultationId: string, texts: string[]): Promise<void> {
  const now = new Date().toISOString();
  for (const text of texts) {
    await typedEnv.DB.prepare(
      "INSERT INTO consultation_submissions (id, consultation_id, submission_hash, feedback_text, themes, created_at) VALUES (?, ?, ?, ?, NULL, ?)",
    )
      .bind(crypto.randomUUID(), consultationId, crypto.randomUUID(), text, now)
      .run();
  }
}

function auth(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

async function closeConsultation(token: string, id: string): Promise<void> {
  const response = await SELF.fetch(`${API}/api/consultations/${id}/close`, {
    method: "POST",
    headers: auth(token),
  });
  expect(response.status).toBe(200);
}

async function setup(responses = RESPONSES): Promise<{ token: string; id: string }> {
  const token = await registerOwner();
  await seedBusiness(token);
  const consultation = await createConsultation(token);
  await seedResponses(consultation.id, responses);
  await closeConsultation(token, consultation.id);
  return { token, id: consultation.id };
}

beforeEach(async () => {
  await typedEnv.DB.batch([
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

describe("summary generation", () => {
  it("requires at least five responses", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const consultation = await createConsultation(token);
    await seedResponses(consultation.id, RESPONSES.slice(0, 4));
    await closeConsultation(token, consultation.id);

    const response = await SELF.fetch(`${API}/api/consultations/${consultation.id}/summary/generate`, {
      method: "POST",
      headers: auth(token),
    });
    expect(response.status).toBe(400);
    expect((await response.json()) as { code: string }).toMatchObject({ code: "NOT_ENOUGH_RESPONSES" });
  });

  it("rejects generation and publication while the consultation is open", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const consultation = await createConsultation(token);
    await seedResponses(consultation.id, RESPONSES);

    const generateResponse = await SELF.fetch(`${API}/api/consultations/${consultation.id}/summary/generate`, {
      method: "POST",
      headers: auth(token),
    });
    expect(generateResponse.status).toBe(409);
    expect((await generateResponse.json()) as { code: string }).toMatchObject({ code: "CONSULTATION_OPEN" });

    const publish = await SELF.fetch(`${API}/api/consultations/${consultation.id}/summary/publish`, {
      method: "POST",
      headers: auth(token),
    });
    expect(publish.status).toBe(409);
    expect((await publish.json()) as { code: string }).toMatchObject({ code: "CONSULTATION_OPEN" });
  });

  it("enforces k-anonymity and never includes raw feedback", async () => {
    const { token, id } = await setup();
    const response = await SELF.fetch(`${API}/api/consultations/${id}/summary/generate`, {
      method: "POST",
      headers: auth(token),
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      summary_text: string;
      themes: Array<{ theme: string; responses: number; included: boolean; agree: number; disagree: number }>;
      suppressed_themes: number;
      agreement_areas: string;
      published: boolean;
    };

    const distribution = body.themes.find((theme) => theme.theme === "distribution")!;
    expect(distribution).toMatchObject({ responses: 5, included: true, agree: 3, disagree: 2 });
    expect(body.themes).toHaveLength(1);
    expect(body.themes.every((theme) => theme.included)).toBe(true);
    expect(body.suppressed_themes).toBe(2);
    expect(body.agreement_areas).toContain("How tips are shared");
    expect(body.published).toBe(false);

    expect(body.summary_text).toContain("How tips are shared");
    expect(body.summary_text).not.toContain("When tips are paid");
    expect(body.summary_text).not.toContain("Roles and eligibility");
    for (const raw of RESPONSES) {
      expect(body.summary_text).not.toContain(raw);
    }
    expect(body.summary_text).not.toContain("pooled");
    expect(body.summary_text).not.toContain("kitchen");
  });

  it("regenerates before publication but not after", async () => {
    const { token, id } = await setup();
    const first = await SELF.fetch(`${API}/api/consultations/${id}/summary/generate`, {
      method: "POST",
      headers: auth(token),
    });
    expect(first.status).toBe(201);
    const second = await SELF.fetch(`${API}/api/consultations/${id}/summary/generate`, {
      method: "POST",
      headers: auth(token),
    });
    expect(second.status).toBe(200);
  });

  it("protects generation across businesses (IDOR)", async () => {
    const { id } = await setup();
    const otherToken = await registerOwner("summary-other@example.co.uk");
    await seedBusiness(otherToken);
    const response = await SELF.fetch(`${API}/api/consultations/${id}/summary/generate`, {
      method: "POST",
      headers: auth(otherToken),
    });
    expect(response.status).toBe(404);
  });
});

describe("summary access and publication", () => {
  async function generate(token: string, id: string): Promise<void> {
    const response = await SELF.fetch(`${API}/api/consultations/${id}/summary/generate`, {
      method: "POST",
      headers: auth(token),
    });
    expect(response.status).toBe(201);
  }

  it("hides unpublished summaries from anonymous visitors", async () => {
    const { token, id } = await setup();
    await generate(token, id);

    const owner = await SELF.fetch(`${API}/api/consultations/${id}/summary`, {
      headers: auth(token),
    });
    expect(owner.status).toBe(200);

    const anon = await SELF.fetch(`${API}/api/consultations/${id}/summary`);
    expect(anon.status).toBe(404);
  });

  it("publishes after close and exposes only included themes publicly", async () => {
    const { token, id } = await setup();
    await generate(token, id);

    const publish = await SELF.fetch(`${API}/api/consultations/${id}/summary/publish`, {
      method: "POST",
      headers: auth(token),
    });
    expect(publish.status).toBe(200);

    const again = await SELF.fetch(`${API}/api/consultations/${id}/summary/publish`, {
      method: "POST",
      headers: auth(token),
    });
    expect(again.status).toBe(409);

    const anon = await SELF.fetch(`${API}/api/consultations/${id}/summary`);
    expect(anon.status).toBe(200);
    const publicBody = (await anon.json()) as {
      themes: Array<{ theme: string }>;
      published_at: string;
    };
    expect(publicBody.themes.map((theme) => theme.theme)).toEqual(["distribution"]);
    expect(publicBody.published_at).toBeTruthy();

    const download = await SELF.fetch(`${API}/api/consultations/${id}/summary/download`);
    expect(download.status).toBe(200);
    expect(download.headers.get("Content-Type")).toContain("text/plain");
    expect(download.headers.get("Content-Disposition")).toContain("attachment");
    expect(await download.text()).toContain("Anonymised summary");
  });

  it("allows employer edits before publication only", async () => {
    const { token, id } = await setup();
    await generate(token, id);

    const edit = await SELF.fetch(`${API}/api/consultations/${id}/summary`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(token) },
      body: JSON.stringify({ summary_text: "Edited by the employer before publishing." }),
    });
    expect(edit.status).toBe(200);
    expect(await edit.json()).toMatchObject({ summary_text: "Edited by the employer before publishing." });

    await SELF.fetch(`${API}/api/consultations/${id}/summary/publish`, {
      method: "POST",
      headers: auth(token),
    });

    const lateEdit = await SELF.fetch(`${API}/api/consultations/${id}/summary`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(token) },
      body: JSON.stringify({ summary_text: "Too late." }),
    });
    expect(lateEdit.status).toBe(409);

    const lateGenerate = await SELF.fetch(`${API}/api/consultations/${id}/summary/generate`, {
      method: "POST",
      headers: auth(token),
    });
    expect(lateGenerate.status).toBe(409);
  });

  it("rejects empty or oversized edits", async () => {
    const { token, id } = await setup();
    await generate(token, id);
    for (const body of [{ summary_text: "  " }, { summary_text: "x".repeat(10_001) }, {}]) {
      const response = await SELF.fetch(`${API}/api/consultations/${id}/summary`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...auth(token) },
        body: JSON.stringify(body),
      });
      expect(response.status).toBe(400);
    }
  });

  it("stores owner theme outcomes, hides them until publication, then shows staff", async () => {
    const { token, id } = await setup();
    await generate(token, id);

    const put = await SELF.fetch(`${API}/api/consultations/${id}/summary/outcomes`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(token) },
      body: JSON.stringify({
        theme: "distribution",
        response_text: "We will keep the pool but weight shares by hours worked.",
      }),
    });
    expect(put.status).toBe(200);
    expect((await put.json()) as { theme_outcomes: Record<string, string> }).toMatchObject({
      theme_outcomes: { distribution: "We will keep the pool but weight shares by hours worked." },
    });

    const badTheme = await SELF.fetch(`${API}/api/consultations/${id}/summary/outcomes`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(token) },
      body: JSON.stringify({ theme: "nonsense", response_text: "x" }),
    });
    expect(badTheme.status).toBe(400);

    expect((await SELF.fetch(`${API}/api/consultations/${id}/summary`)).status).toBe(404);

    expect(
      (
        await SELF.fetch(`${API}/api/consultations/${id}/summary/publish`, {
          method: "POST",
          headers: auth(token),
        })
      ).status,
    ).toBe(200);

    const anon = await SELF.fetch(`${API}/api/consultations/${id}/summary`);
    expect(anon.status).toBe(200);
    expect((await anon.json()) as { theme_outcomes: Record<string, string> }).toMatchObject({
      theme_outcomes: { distribution: "We will keep the pool but weight shares by hours worked." },
    });

    const ownerView = (await (
      await SELF.fetch(`${API}/api/consultations/${id}/summary`, { headers: auth(token) })
    ).json()) as { outcomes_published_at: string | null };
    expect(ownerView.outcomes_published_at).toBeTruthy();

    const late = await SELF.fetch(`${API}/api/consultations/${id}/summary/outcomes`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(token) },
      body: JSON.stringify({ theme: "distribution", response_text: "Too late." }),
    });
    expect(late.status).toBe(409);
  });

  it("records outcomes without a summary and shows them to staff after close", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const consultation = await createConsultation(token);
    await seedResponses(consultation.id, RESPONSES.slice(0, 3));

    const put = await SELF.fetch(`${API}/api/consultations/${consultation.id}/summary/outcomes`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(token) },
      body: JSON.stringify({
        theme: "distribution",
        response_text: "Small team: we will review shares at the next rota meeting.",
      }),
    });
    expect(put.status).toBe(200);
    expect((await put.json()) as { theme_outcomes: Record<string, string> }).toMatchObject({
      theme_outcomes: { distribution: "Small team: we will review shares at the next rota meeting." },
    });

    const exported = await SELF.fetch(`${API}/api/business/export`, { headers: auth(token) });
    expect(exported.status).toBe(200);
    expect(
      (await exported.json()) as { consultation_theme_outcomes: Array<Record<string, string>> },
    ).toMatchObject({
      consultation_theme_outcomes: [
        {
          consultation_id: consultation.id,
          theme: "distribution",
          response_text: "Small team: we will review shares at the next rota meeting.",
        },
      ],
    });

    const openPublic = (await (
      await SELF.fetch(`${API}/api/consultations/${consultation.id}/public`)
    ).json()) as { theme_outcomes: unknown[] };
    expect(openPublic.theme_outcomes).toEqual([]);

    await closeConsultation(token, consultation.id);
    const stillHidden = (await (
      await SELF.fetch(`${API}/api/consultations/${consultation.id}/public`)
    ).json()) as { theme_outcomes: unknown[] };
    expect(stillHidden.theme_outcomes).toEqual([]);

    const publishOutcomes = await SELF.fetch(
      `${API}/api/consultations/${consultation.id}/summary/outcomes/publish`,
      { method: "POST", headers: auth(token) },
    );
    expect(publishOutcomes.status).toBe(200);
    expect((await publishOutcomes.json()) as { outcomes_published_at: string | null }).toMatchObject({
      outcomes_published_at: expect.any(String),
    });

    const closedPublic = (await (
      await SELF.fetch(`${API}/api/consultations/${consultation.id}/public`)
    ).json()) as {
      theme_outcomes: Array<{ theme: string; label: string; response_text: string }>;
    };
    expect(closedPublic.theme_outcomes).toMatchObject([
      {
        theme: "distribution",
        label: "How tips are shared",
        response_text: "Small team: we will review shares at the next rota meeting.",
      },
    ]);

    const latePut = await SELF.fetch(`${API}/api/consultations/${consultation.id}/summary/outcomes`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(token) },
      body: JSON.stringify({ theme: "distribution", response_text: "Too late." }),
    });
    expect(latePut.status).toBe(409);

    const republish = await SELF.fetch(
      `${API}/api/consultations/${consultation.id}/summary/outcomes/publish`,
      { method: "POST", headers: auth(token) },
    );
    expect(republish.status).toBe(409);
  });

  it("reloads saved outcomes for the owner when no summary exists", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const consultation = await createConsultation(token);
    await seedResponses(consultation.id, RESPONSES.slice(0, 2));

    const put = await SELF.fetch(`${API}/api/consultations/${consultation.id}/summary/outcomes`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(token) },
      body: JSON.stringify({ theme: "distribution", response_text: "Reloadable outcome text." }),
    });
    expect(put.status).toBe(200);

    const get = await SELF.fetch(`${API}/api/consultations/${consultation.id}/summary/outcomes`, {
      headers: auth(token),
    });
    expect(get.status).toBe(200);
    expect((await get.json()) as { theme_outcomes: Record<string, string> }).toMatchObject({
      consultation_id: consultation.id,
      theme_outcomes: { distribution: "Reloadable outcome text." },
    });

    const anon = await SELF.fetch(`${API}/api/consultations/${consultation.id}/summary/outcomes`);
    expect(anon.status).toBe(401);

    const otherToken = await registerOwner("outcomes-other@example.co.uk");
    await seedBusiness(otherToken);
    const foreign = await SELF.fetch(`${API}/api/consultations/${consultation.id}/summary/outcomes`, {
      headers: auth(otherToken),
    });
    expect(foreign.status).toBe(404);
  });

  it("reloads saved outcomes for the owner when no summary exists", async () => {
    const token = await registerOwner();
    await seedBusiness(token);
    const consultation = await createConsultation(token);
    await seedResponses(consultation.id, RESPONSES.slice(0, 2));

    const put = await SELF.fetch(`${API}/api/consultations/${consultation.id}/summary/outcomes`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(token) },
      body: JSON.stringify({ theme: "distribution", response_text: "Reloadable outcome text." }),
    });
    expect(put.status).toBe(200);

    const get = await SELF.fetch(`${API}/api/consultations/${consultation.id}/summary/outcomes`, {
      headers: auth(token),
    });
    expect(get.status).toBe(200);
    expect((await get.json()) as { theme_outcomes: Record<string, string> }).toMatchObject({
      consultation_id: consultation.id,
      theme_outcomes: { distribution: "Reloadable outcome text." },
    });

    const anon = await SELF.fetch(`${API}/api/consultations/${consultation.id}/summary/outcomes`);
    expect(anon.status).toBe(401);

    const otherToken = await registerOwner("outcomes-other@example.co.uk");
    await seedBusiness(otherToken);
    const foreign = await SELF.fetch(`${API}/api/consultations/${consultation.id}/summary/outcomes`, {
      headers: auth(otherToken),
    });
    expect(foreign.status).toBe(404);
  });

});
