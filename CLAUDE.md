# Vailmoot: fair tip consultations — Agent Coordination

## Source of truth

`docs/specs/` contains the approved specifications authored by Claude Code
(Lead Architect / Technical Director). OpenCode implements assigned tasks from
`docs/tasks/` and does not independently redesign the product.

## Roles

- Architecture & independent review: Claude Code
- Implementation & testing: OpenCode
- Version control: GitHub
- Production deployment & payments/secrets configuration: Human approval

## Working rules

- One assigned milestone at a time; use branch `task/NN-<slug>`.
- Do not alter architecture or specs without Claude approval.
- Do not commit secrets or deploy to production.
- Run typecheck, lint, and tests before committing; report actual results.

## Automated review

`.github/workflows/review.yml` runs `.github/scripts/review-changes.mjs` on every push
and on pull requests targeting main. It is deterministic — no LLM or external API key.

It checks:
- Changed files (by category: worker, frontend, migrations, tests, configs, docs, CI)
- Committed secrets (Stripe keys, GitHub tokens, Cloudflare/Stripe env vars)
- Committed local-only config files (`.env`, `.dev.vars`)
- Branch naming (`task/NN-<slug>` on non-default branches)
- `npm run typecheck`, `npm run lint`, `npm run test`

To run it locally: `node .github/scripts/review-changes.mjs`. Non-zero exit means findings
that should be fixed before merging.
