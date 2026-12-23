# Tip-Policy Kit — Agent Coordination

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
