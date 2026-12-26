# DECISIONS: repeat submissions ("ballot stuffing") vs anonymity

Status: current behaviour documented; no option below has been built.
Decision needed from product owner before any change.

## How one person can submit repeatedly today

Staff responses are anonymous by design: no account, no email, no name is
collected (`frontend/js/consult.js`, `worker/src/routes/consultations.ts`
`submitFeedback`). Duplicate prevention uses a per-browser random token:

- The browser generates a UUID (`crypto.randomUUID()`), stores it in
  `localStorage` under `vailmoot_respondent_<consultationId>`, and sends it
  once per submission.
- The server stores only `sha256(token | consultation_id)` and rejects a
  second submission with the same token for that consultation, forever
  (no per-day reset since the shared-Wi-Fi fix).
- Turnstile bot checks run before the insert, and submissions are rate
  limited to 60/hour per consultation + source IP.

A determined person can therefore submit again by:

1. Opening a private/incognito window (fresh token).
2. Clearing site data / deleting the `localStorage` key (fresh token).
3. Using a second browser, browser profile, or device (fresh token).
4. Automating a real browser and rotating tokens (Turnstile raises the
   cost but is not identity proof).

Impact if done: themes and agree/disagree counts can be skewed, and one
person could in principle manufacture the 5-response threshold that
unlocks summary generation. Honest staff on shared office Wi-Fi are not
affected (each device has its own token) — that was the binding
constraint when IP-based dedup was removed.

## Options

| # | Option | Integrity gain | Anonymity cost | Operational cost |
|---|--------|---------------|----------------|------------------|
| 1 | **Keep browser token (status quo)** | Low–medium: blocks accidental double-submits from one browser; trivially evaded deliberately | None: no identity collected or stored | None |
| 2 | **Single-use invite codes** issued by the owner per consultation (hashed server-side, consumed on use) | High if one code per worker: repeat voting needs more codes | Medium: whoever issues codes may be able to map code → person unless distribution is blind (e.g. shuffled printed codes). The platform itself need only store hashes | Owner administers distribution; lost-code support; codes expire with the consultation |
| 3 | **Verified respondent sign-in** (magic-link email, one response per verified address per consultation) | Highest against casual stuffing (still bypassable with many addresses) | Highest: emails are identity-bearing personal data held by the platform; owner must never receive them; likely chilling effect on honest feedback | Email deliverability, account/session support, GDPR duties for respondent emails |

Not viable: IP-based dedup. Offices share one public IP (NAT), so it
blocks distinct co-workers — the original launch-blocking defect — and
is evaded by VPN/mobile-data rotation anyway.

## Recommendation trigger

Stay with option 1 unless there is evidence of deliberate stuffing in a
real consultation. If that evidence appears, prefer option 2 with blind
distribution (codes handed out without recording who received which),
which restores one-person-one-response while keeping the platform
identity-free. Option 3 should only be adopted if a future legal or
customer requirement explicitly demands verifiable respondents, fully
accepting the anonymity and data-protection costs above.
