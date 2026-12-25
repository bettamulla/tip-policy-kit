import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/index";

const typedEnv = env as unknown as Env;

describe("health and CORS", () => {
  it("returns ok from GET /api/health", async () => {
    const response = await SELF.fetch("https://example.com/api/health");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("returns 404 JSON for unknown routes", async () => {
    const response = await SELF.fetch("https://example.com/api/unknown");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: "Not found",
      code: "NOT_FOUND",
    });
  });

  it("allows configured Pages origin", async () => {
    const response = await SELF.fetch("https://example.com/api/health", {
      headers: { Origin: typedEnv.PAGES_ORIGIN },
    });
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      typedEnv.PAGES_ORIGIN,
    );
  });

  it("does not reflect untrusted origins", async () => {
    const response = await SELF.fetch("https://example.com/api/health", {
      headers: { Origin: "https://evil.example" },
    });
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("handles preflight requests", async () => {
    const response = await SELF.fetch("https://example.com/api/health", {
      method: "OPTIONS",
      headers: { Origin: typedEnv.PAGES_ORIGIN },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      typedEnv.PAGES_ORIGIN,
    );
  });
});

describe("D1 initial schema", () => {
  it("creates all tables from DATABASE_SCHEMA.md", async () => {
    const { results } = await typedEnv.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != 'd1_migrations' ORDER BY name",
    ).all<{ name: string }>();

    expect(results.map((row) => row.name)).toEqual([
      "businesses",
      "consultation_submissions",
      "consultation_summaries",
      "consultation_theme_outcomes",
      "consultations",
      "password_reset_tokens",
      "payments",
      "policies",
      "review_reminders",
      "sessions",
      "users",
    ]);
  });

  it("creates all required indexes", async () => {
    const { results } = await typedEnv.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%' ORDER BY name",
    ).all<{ name: string }>();

    expect(results.map((row) => row.name)).toEqual([
      "idx_businesses_user_id",
      "idx_consultation_submissions_consultation_id",
      "idx_consultations_business_id",
      "idx_password_reset_tokens_user_id",
      "idx_policies_business_id",
      "idx_review_reminders_policy_id_scheduled_at",
      "idx_sessions_user_id_expires_at",
      "idx_users_email",
    ]);
  });
});
