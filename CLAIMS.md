# CLAIMS: legal claims in the UI and generated policy, with official sources

Audit date: 2026-12-26. Scope: statements in `frontend/*.html` (UI copy)
and `worker/src/lib/policy.ts` (generated policy text) that assert or imply
a legal duty, right, date, or legal status. Pure product statements
(confirmed against the code/tests) are listed separately at the end.

Status key:

- **Verified** — official source states the claim.
- **Partially verified** — official source supports the substance with
  scope/wording differences noted.
- **Unverifiable** — no official source found for the claim as worded.
- **Product statement** — describes this service's own behaviour
  (verified in code), not a statement of law.

No legal wording in the UI or policy template was changed by this audit.

## Tipping duties (from 1 January 2027)

| # | Claim (short quote) | Where | Official source | Status |
|---|---------------------|-------|-----------------|--------|
| 1 | "From 1 January 2027, employers will need to consult before creating, updating or reviewing a tipping policy" / "Consult affected workers before creating or revising a tipping policy" | `index.html` "What changes in 2027"; `terms.html` §3 | Employment Rights Act 1996 s.27I(2A), inserted by Employment Rights Act 2025 s.14 (legislation.gov.uk/ukpga/2025/36/section/14); [Acas: January 2027 law changes](https://www.acas.org.uk/tips-and-service-charges/january-2027-law-changes); [GOV.UK tips factsheet](https://www.gov.uk/government/publications/employment-rights-bill-factsheets/tips-and-gratuities) | **Verified** |
| 2 | Consultation via trade-union or elected/worker representatives where they exist, directly with workers if none; site wording: "involving representatives where appropriate", "Confirm … whether representative consultation applies" | `terms.html` §3; `index.html`; `policy.ts` §5 | ERA 1996 s.27I(2A)(a)–(b); revised Code of Practice para. (e) and §35 (consult through recognised union representatives where recognised) | **Verified** — note: the site's "where appropriate" understates the mandatory via-representatives route where representatives exist |
| 3 | "Make an anonymised summary of consultation feedback available to affected workers" | `index.html`; `terms.html` §3; `policy.ts` §6 | Code of Practice (Fair and Transparent Distribution of Tips) para. (f): summary available to all workers at the place of business; GOV.UK factsheet: "all affected workers"; Acas January 2027 page | **Verified**. Tension to review legally: Acas also says employers must keep records of consultation feedback and make "these records" available to all workers at the place of work — broader than this service's summaries-only model |
| 4 | "Keep a written tipping policy where one is required" | `index.html` | ERA 1996 s.27I (Employment (Allocation of Tips) Act 2023, in force 1 Oct 2024); [Acas: policies and records](https://www.acas.org.uk/tips-and-service-charges/policies-and-records) — duty applies where tips are paid more than "occasionally or exceptionally" and the employer has control/significant influence | **Verified** (conditional scope, correctly hedged on the site) |
| 5 | "Review the policy at least every three years" (and consult on review) | `index.html`; `policy.ts` §7 Review | ERA 1996 s.27I(3A)–(3B) (first review within 3 years of first version made available, then ≤3-year intervals); Code para. 34; Acas January 2027 page | **Verified** |
| 6 | Employers remain responsible for a genuine consultation, considering feedback and final decisions; submitting a form alone does not prove/shape compliance | `terms.html` §§3–4; `index.html` notice; `policy.ts` §8 | Duty holder is the employer (s.27I); GOV.UK factsheet: consultation "must represent a genuine consultation – not simply a paper exercise" | **Verified in substance** ("genuine" is the factsheet's gloss; the statute imposes the duty on the employer) |
| 7 | Site framing addresses "UK" businesses/workplaces generally | `index.html` hero/sections; `terms.html` §1 | ERA 2025 s.14 is headed E+W+S; business.gov.uk employer guidance: changes apply in England, Scotland and Wales, not Northern Ireland | **Partially verified** — the 2027 duties apply in England, Scotland and Wales only; the site's unqualified "UK" framing is broader than the duty's scope |

## Generated policy template (`worker/src/lib/policy.ts`)

| # | Claim | Where | Official source | Status |
|---|-------|-------|-----------------|--------|
| 8 | Workers "should be told, in writing, when tips are paid" (fallback text where no distribution recorded) | §4 Payment timing | No duty in those terms located in the statutory Code duties list (Code para. (d) requires the written policy to be made available; allocation/payment explanation sits in policy-content guidance) | **Unverifiable** as a specific legal prescription — reads as good-practice guidance, not a sourced duty |
| 9 | "Any change to how tips are shared is a change to this policy and is consulted on first" | §3 | Follows from claim 1 (consult before revising) | **Verified** in substance |
| 10 | §6 statement that the summary reports grouped themes only, never individual responses | §6 | Product behaviour (summary engine, k≥5) | **Product statement** — verified in code/tests, not a legal claim |
| 11 | §8 notice: generated with Vailmoot, not legal advice, no compliance guarantee; check GOV.UK/Acas or take qualified advice | §8 | Disclaimer (self-referential); pointer to official guidance at gov.uk/acas.org.uk exists | **Product statement** |

## Privacy and data rights (`privacy.html`)

| # | Claim | Where | Official source | Status |
|---|-------|-------|-----------------|--------|
| 12 | Individuals may have rights to access, rectify, erase or export personal data, and to object to or restrict processing | §6 Your rights | UK GDPR Arts. 15 (access), 16 (rectification), 17 (erasure), 18 (restriction), 20 (portability), 21 (object) — legislation.gov.uk/eur/2016/679 | **Verified** (each right subject to its article conditions; the page hedges with "Depending on your jurisdiction") |
| 13 | Worker consultation data is controlled by the employer as data controller | §6 | Controller allocation is fact-dependent (who determines purposes/means); ICO guidance on controllers/processors | **Partially verified** — plausible allocation for employer-run consultations, but fact-dependent and should be confirmed in the operator's own legal review; not verified from a single official statement |
| 14 | Consultation feedback is retained three years then deleted | §4 | Operator-configured retention (`worker/src/lib/retention.ts`, default 1095 days) | **Product statement** verified in code. Distinct from the statutory duty to keep records of tip amounts for 3 years from payment (Acas, policies and records), which this statement does not claim to satisfy |

## Product statements in legal-adjacent copy (code-verified, not law)

| # | Statement | Where | Basis |
|---|-----------|-------|-------|
| P1 | Access is £29 one-off via Stripe; account provisioned after payment confirmation; permanent dashboard | `terms.html` §2; `index.html` pricing | Own pricing/checkout flow. Caveat: the server gate checks confirmed-payment status; the paid amount is recorded but not compared with £29 |
| P2 | Passwords/tokens salted/hashed; server-side access checks; encryption in transit | `privacy.html` §5 | Code (`crypto.ts`, auth middleware, HTTPS deployment assumption) |
| P3 | Raw feedback never shown publicly; minimum group sizes before publication | `privacy.html` §3; `index.html` FAQ | Summary engine k≥5 + owner-view filtering (see tests) |
| P4 | "Not legal advice" service disclaimer | `terms.html` §3; footers | Self-referential disclaimer; no official source applicable |

## Summary

- Core 2027 duties (consult before creating/revising, via representatives
  where they exist, anonymised summary to affected workers, three-year
  review) are **verified** against ERA 1996 s.27I (as amended by ERA 2025
  s.14), the revised statutory Code of Practice, GOV.UK and Acas.
- Flagged for legal review (wording unchanged): the "UK" framing vs the
  E&W+S scope (claim 7); Acas on keeping/making available feedback records
  vs the summaries-only model (claim 3 note); the fact-dependent
  controller allocation (claim 13); and the unverifiable "in writing when
  tips are paid" prescription (claim 8).
