/**
 * Data lifecycle jobs: consultation-feedback retention and housekeeping of
 * expired sessions and password-reset tokens.
 *
 * SECURITY_MODEL: feedback is retained for three years and then deleted,
 * configurable via CONSULTATION_RETENTION_DAYS (clamped to 30..3650 days so a
 * typo cannot wipe data immediately).
 */

import { deleteExpiredResetTokens, deleteExpiredSessions, deleteSubmissionsBefore } from "./db";
import type { Env } from "../index";

export const DEFAULT_RETENTION_DAYS = 1095;
const MIN_RETENTION_DAYS = 30;
const MAX_RETENTION_DAYS = 3650;

export interface RetentionResult {
  retentionDays: number;
  submissionsDeleted: number;
  sessionsDeleted: number;
  resetTokensDeleted: number;
}

export function resolveRetentionDays(value: string | undefined): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < MIN_RETENTION_DAYS || parsed > MAX_RETENTION_DAYS) {
    return DEFAULT_RETENTION_DAYS;
  }
  return parsed;
}

export async function processRetention(
  env: Env,
  now = new Date().toISOString(),
): Promise<RetentionResult> {
  const retentionDays = resolveRetentionDays(env.CONSULTATION_RETENTION_DAYS);
  const cutoff = new Date(Date.parse(now) - retentionDays * 24 * 60 * 60 * 1000).toISOString();

  const submissionsDeleted = await deleteSubmissionsBefore(env.DB, cutoff);
  const sessionsDeleted = await deleteExpiredSessions(env.DB, now);
  const resetTokensDeleted = await deleteExpiredResetTokens(env.DB, now);

  return { retentionDays, submissionsDeleted, sessionsDeleted, resetTokensDeleted };
}
