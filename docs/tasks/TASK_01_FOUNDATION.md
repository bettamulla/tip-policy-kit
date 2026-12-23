# OpenCode Task 01 — Architecture and Repository Foundation

## Objective
Establish the repository scaffold with Cloudflare Pages + Workers + D1 configuration, ready for Milestone 2 implementation.

## Prerequisites
Read: docs/specs/MASTER_SPEC.md, docs/specs/DATABASE_SCHEMA.md, docs/specs/API_SPEC.md, docs/specs/SECURITY_MODEL.md

## Deliverables

### 1. Repository Structure
```
tip-policy-kit/
├── frontend/          # Cloudflare Pages (static site)
│   ├── index.html
│   ├── css/
│   ├── js/
│   └── assets/
├── worker/            # Cloudflare Worker (API)
│   ├── src/
│   │   ├── index.ts   # Worker entry point
│   │   ├── routes/    # Route handlers
│   │   ├── middleware/ # Auth, validation, rate limiting
│   │   └── lib/       # Shared utilities
│   ├── migrations/    # D1 migration SQL files
│   └── wrangler.toml
├── docs/
│   ├── specs/
│   └── tasks/
├── .github/
│   └── workflows/
│       └── ci.yml
├── .env.example
├── .gitignore
├── README.md
└── package.json
```

### 2. Cloudflare Configuration (wrangler.toml)
- D1 database binding
- Environment variables (secrets referenced, not stored)
- Cron trigger for reminders (placeholder)
- Pages compatibility

### 3. D1 Migrations
- Create all tables per DATABASE_SCHEMA.md
- Include all indexes
- Migration file naming: `0001_initial_schema.sql`

### 4. Worker Entry Point
- Hono or lightweight router (minimal dependency)
- Health check endpoint: GET /api/health
- CORS configuration for Pages origin
- Error handling middleware

### 5. GitHub Actions CI
- Run on push/PR to main
- Lint + type check
- Run tests (placeholder for now)
- Deploy to Cloudflare (on main merge, via secrets)

### 6. README.md
- Project overview
- Setup instructions (wrangler, D1, local dev)
- Environment variables documentation

### 7. .env.example
- List all required environment variables with descriptions
- No actual values

## Acceptance Criteria
- [ ] `wrangler dev` starts without errors
- [ ] `GET /api/health` returns `{ "status": "ok" }`
- [ ] D1 migrations apply successfully (`wrangler d1 migrations apply`)
- [ ] All tables exist after migration
- [ ] CI workflow file is valid
- [ ] README explains setup clearly

## Constraints
- Use TypeScript for Worker code
- Minimal dependencies (prefer Cloudflare-native)
- No secrets in repository
- Follow security model from docs/specs/SECURITY_MODEL.md

## Branch
Create branch: `task/01-foundation`
Commit when complete with message: "feat: repository foundation and Cloudflare scaffold"