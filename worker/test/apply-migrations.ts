import { applyD1Migrations, env } from "cloudflare:test";
import type { Env } from "../src/index";

declare global {
  namespace Cloudflare {
    interface Env extends Record<string, unknown> {
      DB: D1Database;
      PAGES_ORIGIN: string;
      TEST_MIGRATIONS: unknown[];
    }
  }
}

await applyD1Migrations(env.DB as unknown as D1Database, env.TEST_MIGRATIONS as never);
