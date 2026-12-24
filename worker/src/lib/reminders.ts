/**
 * Three-year review reminders.
 *
 * Dates always derive from the policy's finalisation date (stored as
 * next_review_date), never from the purchase date. An advance reminder is
 * scheduled 30 days before the review date and a due reminder on it.
 */

import {
  createReviewReminder,
  listDueReminders,
  markReminderFailed,
  markReminderSent,
} from "./db";
import { sendTransactionalEmail } from "./email";
import type { Env } from "../index";

export const ADVANCE_DAYS = 30;

export async function createRemindersForFinalisedPolicy(
  db: D1Database,
  policyId: string,
  nextReviewDate: string,
  now: string,
): Promise<void> {
  const reviewMs = Date.parse(nextReviewDate);
  const advanceAt = new Date(reviewMs - ADVANCE_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await createReviewReminder(db, policyId, "advance", advanceAt, now);
  await createReviewReminder(db, policyId, "due", nextReviewDate, now);
}

export interface ReminderRunResult {
  due: number;
  sent: number;
  failed: number;
  skipped: number;
}

function reminderEmail(
  env: Env,
  reminder: { reminder_type: string; business_name: string; policy_type: string; version: number; next_review_date: string },
): { subject: string; text: string } {
  const reviewDate = reminder.next_review_date.slice(0, 10);
  const dashboard = env.PAGES_ORIGIN ? `${env.PAGES_ORIGIN.replace(/\/+$/, "")}/dashboard.html` : "your Vailmoot: fair tip consultations dashboard";
  const subject =
    reminder.reminder_type === "advance"
      ? `Policy review due soon: ${reminder.business_name}`
      : `Policy review due: ${reminder.business_name}`;
  const text = [
    `Hello,`,
    "",
    reminder.reminder_type === "advance"
      ? `The ${reminder.policy_type} tipping policy (version ${reminder.version}) for ${reminder.business_name} is due for its three-year review on ${reviewDate}.`
      : `The ${reminder.policy_type} tipping policy (version ${reminder.version}) for ${reminder.business_name} is due for its three-year review today, ${reviewDate}.`,
    "",
    "Reviewing the policy means checking it still reflects your tipping arrangements, consulting workers again where needed, and recording the completed review. A new policy version is created for each review.",
    "",
    `Open your dashboard: ${dashboard}`,
    "",
    "Vailmoot: fair tip consultations. Not legal advice.",
  ].join("\n");
  return { subject, text };
}

export async function processDueReminders(
  env: Env,
  now = new Date().toISOString(),
): Promise<ReminderRunResult> {
  const due = await listDueReminders(env.DB, now);
  const result: ReminderRunResult = { due: due.length, sent: 0, failed: 0, skipped: 0 };

  for (const reminder of due) {
    const { subject, text } = reminderEmail(env, reminder);
    const emailResult = await sendTransactionalEmail(env, reminder.email, subject, text);
    if (emailResult === "sent") {
      await markReminderSent(env.DB, reminder.id, now);
      result.sent += 1;
    } else if (emailResult === "failed") {
      await markReminderFailed(env.DB, reminder.id);
      result.failed += 1;
    } else {
      // Leave scheduled so it is sent once email is configured.
      result.skipped += 1;
    }
  }

  return result;
}
