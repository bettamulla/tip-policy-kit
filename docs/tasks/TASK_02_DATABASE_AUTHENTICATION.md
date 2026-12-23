# OpenCode Task 02 — Database and Authentication

## Objective
Implement Milestone 2: user registration, login, logout, password reset, and session management against the D1 database, per the approved specs. This is the auth foundation every other milestone depends on.

## Prerequisites
Read: docs/specs/MASTER_SPEC.md, docs/specs/DATABASE_SCHEMA.md, docs/specs/API_SPEC.md, docs/specs/SECURITY_MODEL.md

## Deliverables

### 1. Worker lib utilities (`worker/src/lib/`)
- `uuid.ts` — `generateId()` returning UUID v4 string.
- `crypto.ts` — `hashPassword(password)`, `verifyPassword(password, hash)` (bcrypt or argon2 via Web Crypto where feasible; if a dependency is required, use a Cloudflare-compatible library such as `@node-rs/bcrypt` or `argon2` and document the choice), `generateToken()` (random 256-bit token as hex), `sha256Hex(input)` for session/reset token hashing.
- `db.ts` — typed D1 helpers: `getUserByEmail`, `createUser`, `createSession`, `getSessionByTokenHash`, `deleteSession`, `createResetToken`, `consumeResetToken`, `updatePassword`.

### 2. Auth routes (`worker/src/routes/auth.ts`)
Implement per API_SPEC.md:
- `POST /api/auth/register` — body `{ email, password }`; validate email format and password length (min 10); create user with role `business_owner`; create session; return `{ token, user }` (user excludes password_hash). Status 201.
- `POST /api/auth/login` — body `{ email, password }`; verify credentials; create session; return `{ token, user }`. Rate limit: 5 attempts per 15 min per IP (in-memory best-effort acceptable for M2; document limitation).
- `POST /api/auth/logout` — revoke session via Bearer token; return 204.
- `POST /api/auth/forgot-password` — body `{ email }`; if user exists, create single-use reset token (1 hour expiry) and store hashed token; always return 202 (no enumeration). Email sending is out of scope for M2 — log token to console in dev only; document.
- `POST /api/auth/reset-password` — body `{ token, password }`; consume token, update password, invalidate all sessions for user; return 204.

### 3. Auth middleware (`worker/src/middleware/auth.ts`)
- `requireAuth(request, env)` → `{ user, businessId? }` or 401 response. Reads Bearer token, hashes, looks up session, checks expiry (7-day idle / 30-day absolute). Update `sessions` last-used not required for M2; document.

### 4. Routing
- Wire auth routes into `worker/src/index.ts` router (extend existing `handleRequest` or introduce a minimal router). Keep `/api/health` working.
- Error responses use `{ error, code }` format with appropriate HTTP status.

### 5. Business profile endpoints (`worker/src/routes/business.ts`) — auth required
- `GET /api/business` — returns current user's business (or 404 if none).
- `PUT /api/business` — upsert business profile for current user (validate fields: name, business_type, workplace_location, jurisdiction, worker_count, tipping_arrangements JSON, existing_policy_status, consultation_required boolean). Returns business.

### 6. Tests (`worker/test/auth.test.ts`)
- Register success → 201, token present, user returned without password_hash.
- Register duplicate email → 409.
- Register invalid email/password → 400.
- Login success → 200 + token.
- Login wrong password → 401.
- Logout → 204 and subsequent request with token → 401.
- Forgot-password → 202 always (existing and non-existing email).
- Reset-password with valid token → 204; login with new password works; old sessions invalidated.
- Reset-password with invalid/expired token → 400.
- Business GET without business → 404; PUT creates; GET returns it.
- Auth required endpoints return 401 without token.
- All tests must pass with `npm test`.

### 7. Migrations
- No new migration required unless adding a column; if any schema change is needed, create `0002_*.sql` and document.

## Acceptance Criteria
- [ ] `npm run typecheck` passes with no errors.
- [ ] `npm run lint` passes.
- [ ] All tests pass (`npm test`).
- [ ] `wrangler dev` starts; manual smoke test of register/login/logout works.
- [ ] No secrets committed; `.env.example` updated if new vars added.
- [ ] Rate limiting and password policy documented (even if best-effort).

## Constraints
- Use TypeScript for all Worker code.
- Minimal dependencies; prefer Cloudflare-native APIs.
- No secrets in repository.
- Follow security model: passwords hashed, session tokens stored as SHA-256 hash, reset tokens single-use + 1 hour expiry.
- Do not implement email sending, Stripe, or consultation features (later milestones).
- Every resource query scoped to authenticated user; IDOR protection enforced.

## Branch
Create branch: `task/02-database-authentication`
Commit when complete with message: "feat: database and authentication (M2)"