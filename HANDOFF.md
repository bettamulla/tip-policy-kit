# Handoff

## T1
- Changed: policy §6 now lists every saved theme response (any theme, with or without a summary) with whitespace collapsed so text cannot forge headings; no counts for suppressed themes.
- Tested: typecheck clean; npm test 112 worker + 9 frontend pass, including new no-summary/collapse and suppressed-theme policy tests.
- Unsure: PDF verified via the shared markdown content and download, not extracted PDF text.

## T2
- Changed: owner-only GET summary/outcomes endpoint; summary page with no summary now prefills saved responses into the outcome boxes on reload.
- Tested: typecheck clean; npm test 113 worker + 9 frontend pass (owner reload 200, anonymous 401, foreign business 404).
- Unsure: browser prefill verified by API test plus static assertion, not a live browser run.

## T3
- Changed: outcomes_published_at gate (migration 0007); "Publish responses to staff" works without a summary, confirms, then freezes; publishing a summary publishes responses too; staff visibility and all on-screen wording aligned to the publish action.
- Tested: typecheck clean; npm test 113 worker + 9 frontend pass (hidden until publish, freeze 409, republish 409, summary-publish sets outcomes_published_at).
- Unsure: JS publish flow verified by API tests plus static assertions, not a live browser run.

## T4
- Changed: outcome textarea input events re-enable that theme's Save button and restore its label after a save.
- Tested: typecheck clean; npm test 113 worker + 9 frontend pass (static assertions for the input listener; JS syntax checked).
- Unsure: re-enable behaviour verified statically, not in a live browser.

## T5
- Changed: new worker/test/journeys.test.ts covering register->consult->respond (shared IP, distinct tokens)->close->owner outcomes->publish->policy->markdown/PDF for teams of 3 and 6.
- Tested: typecheck clean; npm test 115 worker + 9 frontend pass.
- Unsure: PDF asserted by header/bytes and shared markdown content, not rendered-text extraction.

## T6
- Changed: new worker/test/isolation.test.ts — business B gets 404 on all 18 consultation/summary/outcome/policy routes into A's resources, self-scoped export/status leak nothing of A's, anon 401, cron wrong-secret 401, A's records intact afterwards. No code gaps found, so no production changes.
- Tested: typecheck clean; npm test 116 worker + 9 frontend pass.
- Unsure: logout is session-self-scoped by construction and not exercised cross-business.

## T7
- Changed: DECISIONS.md documents repeat-submission paths under the current per-browser token and compares status quo vs invite codes vs verified sign-in with anonymity costs. Nothing built.
- Tested: typecheck clean; npm test 116 worker + 9 frontend pass (docs only).
- Unsure: option choice and trigger threshold are product-owner decisions.

## T8
- Changed: LAUNCH.md inventories every unset key/ID/link/email setting/legal detail from wrangler.toml, Env, config.js, .env.example and the legal pages, with where each goes and how to set it; no values invented; unused STRIPE_SECRET_KEY/SESSION_SECRET flagged.
- Tested: typecheck clean; npm test 116 worker + 9 frontend pass (docs only).
- Unsure: Pages-vs-Vercel choice and staging D1 separation are operator decisions flagged in the doc.

## T9
- Changed: CLAIMS.md audits every legal claim in the UI and generated policy against ERA 1996 s.27I / ERA 2025 s.14, the revised Code of Practice, GOV.UK, Acas and UK GDPR; unverifiable/partial claims flagged (UK-vs-E&W+S scope, Acas feedback-records tension, controller allocation, "in writing when paid"). No legal wording changed.
- Tested: typecheck clean; npm test 116 worker + 9 frontend pass (docs only).
- Unsure: claim 8 ("in writing when tips are paid") and claim 13 (controller allocation) could not be verified from official sources checked.
