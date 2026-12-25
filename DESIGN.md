---
version: alpha
name: Vailmoot
description: Warm coral paper system for a UK tipping-policy consultation toolkit.
colors:
  paper: "oklch(97% 0.006 55)"
  paper-2: "oklch(94.5% 0.007 55)"
  paper-3: "oklch(91.5% 0.009 55)"
  ink: "oklch(21% 0.012 38)"
  ink-2: "oklch(29% 0.013 40)"
  muted: "oklch(47% 0.013 45)"
  rule: "oklch(87% 0.009 55)"
  rule-2: "oklch(81% 0.011 55)"
  accent: "oklch(74% 0.125 30)"
  accent-ink: "oklch(21% 0.012 38)"
  accent-2: "oklch(54% 0.165 29)"
  focus: "oklch(54% 0.17 30)"
  cotton: "oklch(98.8% 0.0045 80)"
  desk: "oklch(94.3% 0.008 64)"
  print: "oklch(23% 0.012 38)"
  board: "oklch(22% 0.011 40)"
  board-type: "oklch(96.5% 0.006 70)"
  paid: "oklch(55.5% 0.15 33)"
  error: "oklch(52% 0.19 27)"
  success: "oklch(50% 0.12 150)"
  gold: "oklch(76% 0.13 82)"
typography:
  display:
    fontFamily: "'Fraunces', Georgia, 'Times New Roman', serif"
    fontSize: "4.25rem"
    fontWeight: 600
    lineHeight: 1.05
    letterSpacing: "-0.03em"
  body:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.55
  outlier:
    fontFamily: "ui-monospace, 'Cascadia Mono', 'Segoe UI Mono', Menlo, Consolas, monospace"
    fontSize: "0.8125rem"
rounded:
  card: "6px"
  input: "10px"
  stock: "6px"
  pill: "999px"
  dash: "10px"
  step: "8px"
  hero-button: "6px"
spacing:
  3xs: "2px"
  2xs: "4px"
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "24px"
  xl: "40px"
  2xl: "64px"
  3xl: "96px"
  4xl: "144px"
motion:
  ease-out:
    duration: "220ms"
    timingFunction: "cubic-bezier(0.16, 1, 0.3, 1)"
  ease-in-out:
    duration: "220ms"
    timingFunction: "cubic-bezier(0.65, 0, 0.35, 1)"
  press:
    duration: "160ms"
    timingFunction: "cubic-bezier(0.16, 1, 0.3, 1)"
components:
  button-primary:
    backgroundColor: "{colors.board}"
    textColor: "{colors.board-type}"
    rounded: "{rounded.stock}"
    height: "48px"
  button-primary-hero:
    backgroundColor: "{colors.accent-2}"
    textColor: "{colors.board-type}"
    rounded: "{rounded.hero-button}"
    height: "48px"
  button-secondary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.stock}"
    height: "48px"
  price-sheet:
    backgroundColor: "{colors.cotton}"
    textColor: "{colors.print}"
    rounded: "{rounded.card}"
  input:
    backgroundColor: "{colors.cotton}"
    textColor: "{colors.print}"
    rounded: "{rounded.input}"
    height: "48px"
---

# Design System: Vailmoot

Source of truth for values is `frontend/css/main.css` `:root`. This file documents those tokens and the rationale an agent needs to apply them consistently. When the two disagree, the CSS wins and this file must be updated in the same change.

## Overview

Vailmoot is a self-service toolkit that helps UK hospitality and service businesses consult workers, summarise feedback anonymously, draft a tipping policy and track its three-year review. Two surfaces, two modes:

- **Persuade** (landing page): centred hero, product-dashboard mock, stat band, step cards, FAQ, closing call to action. The visitor decides whether to pay £29 once.
- **Operate** (app pages: dashboard, consultations, policies, forms): restrained, scannable, known patterns. Precision over personality.

The visual world is a warm paper "desk" — cotton sheets on a pale desk ground, printed in warm ink, with one coral accent. It is deliberately not a generic SaaS blue/white template. The one-off price is set like stationery on a sheet, not as a subscription tier card.

## Colors

A single-ink-plus-accent system on warmed paper. Never pure white, never pure black.

- **Paper** {colors.paper} is the canvas; {colors.paper-2} and {colors.paper-3} are stepped grounds for tinted sections and chips.
- **Cotton** {colors.cotton} is the printable sheet — price sheet, dashboard mock, form cards — lifted by a soft offset shadow, never a hard offset shadow.
- **Ink** {colors.ink} and **ink-2** carry typography on paper; **print** is ink on cotton. **Muted** is secondary text only and must still pass contrast on its ground.
- **Accent** {colors.accent} is the light coral for washes and selection; **accent-2** is the saturated coral reserved for markers, steps, focus-adjacent emphasis and the dark end of hero gradients. Coral is never body text on paper.
- **Board** {colors.board} with **board-type** is the dark band voice (stat band, closing board, primary button). On the stat band the gradient darkens toward the coral end so board-type text keeps AA contrast everywhere.
- **Error** and **success** are functional only (form status). **Paid** tints status text on cotton.
- **Rule** and **rule-2** are hairline borders. Literal hex/rgb/hsl values are allowed only inside `:root`; everything else references tokens (enforced by `tests/frontend.test.mjs`).

## Typography

- Display type is Fraunces (self-hosted woff2 subsets in `frontend/assets/fonts/`, SIL OFL 1.1; weight 600 normal + italic) — a soft serif that gives the printshop/form world its voice. The CSP in `frontend/_headers` is `font-src 'self'`, so the font ships with the site and is never loaded from a CDN. Body text stays on the system grotesk stack for long-form readability. Weight (600) and tight tracking (-0.03em) do the display work; italic coral accent words (e.g. hero "properly.") are the signature.
- Headings use `text-wrap: balance`, `overflow-wrap: break-word`, line-height 1.05–1.2. Display size above is the token maximum; in CSS it is fluid: `clamp(2.5rem, 4.5vw + 0.5rem, 4.25rem)`. Body measure is capped (65ch prose, 52ch lead).
- Prices and figures use tabular numerals.
- The monospace outlier exists for data/code contexts only — never as decoration and never for step numbers (sequence labels use the display sans, semibold).

## Layout

- Container is capped at 72rem with fluid gutters `clamp(1rem, 4vw, 4rem)`. No `100vw` anywhere (would cause horizontal scroll).
- Landing rhythm: centred hero copy → price sheet + dashboard mock panels → stat band → audience chips → 2027 changes (two-column list, notice card) → numbered step cards → FAQ → dark closing board.
- The dashboard mock is pure HTML/CSS with sample data and must always carry an "Illustrative example" badge plus caption. It is architecture, not evidence: no real customer names, figures or claims.
- Step cards are a genuine sequence (describe → share link → summary → policy), so CSS counters are informative, not ornament.
- Header is sticky on desktop only; below 48rem it is static so wrapped nav cannot cover anchored content. `scroll-padding-top` clears the sticky header.

## Components

- **Logo**: a postal-stamp mark in every header — two concentric coral rings with a serif "V" inside, set before the ink wordmark; the same device is the favicon (`frontend/assets/favicon.svg`, Georgia fallback since favicons cannot embed the webfont). It scales 1.07 on hover (fine pointers only). The stamp language repeats on the landing price sheet as a rotated "ONE PAYMENT" stamp.
- **Buttons**: minimum 48px high (44px for nav/compact variants), exact-property transitions only. Primary is flat coral (accent-2) with board-type text on every page, set in uppercase with slight tracking like a printed form label. Content links are accent-2 (nav and footer links keep their muted/ink treatment). Press feedback is `scale(0.97)` at 160ms ease-out — never animate from `scale(0)`, never use ease-in, never put hover motion on touch (`@media (hover: hover) and (pointer: fine)` only).
- **Price sheet**: the £29 figure at display size with tabular numerals, includes list, full-width purchase button. The button is disabled with a "Checkout coming soon" label until a public Stripe Payment Link URL is configured in `frontend/js/config.js`; JS toggles labels via a body class so there is no layout shift.
- **Dashboard mock**: cotton sheet, 20px radius, two-column stat cards, status rows with pill chips. The "Open" chip uses dark board text on a light coral wash (contrast-safe); draft chips use ink-2 on paper-3.
- **Stat band**: four product facts only (£29 one-off, one staff link, 5+ response threshold, 3-year review). Never invent savings, percentages or customer counts.
- **Dashboard (Operate)**: an at-a-glance overview strip (business, consultation/policy counts, next review) populated from the same fetched data as the panels below it — no extra requests. List items are paper cards with a status chip (open/final/published in the coral wash, drafts in paper-3, overdue reviews in error red) and dashed empty-state notes when a list is empty. Profile rows are hairline-divided label/value pairs, two columns on desktop.
- **Forms**: long forms are grouped under serif subheads ("Your workplace", "When it runs", "Representatives"…) with hairline rules between groups; the first group has no rule. Form cards are centred at 40rem. Summary theme items are paper cards with a serif label and muted counts; the published summary text sits in an inset paper card like a printed document.
- **Statement pages** (login, success, cancel, 404): centred narrow column, no header rule. Success carries a large stamp mark; 404 carries a giant coral serif numeral. Legal prose (`privacy.html`, `terms.html`) renders as a cotton sheet card.
- **Forms**: visible labels always (no placeholder-only labels), 48px inputs, hints under fields, status messages with `data-kind` error/success styling.
- **Notice**: cotton card with hairline border for the "not legal advice" disclaimer. This card and its copy are load-bearing.

## Motion

- One authored entrance: hero copy rises 8px and fades over 420ms with the strong ease-out curve, `prefers-reduced-motion: no-preference` only. No scattered section fades, no stagger theatre.
- UI transitions stay under 300ms, animate transform/opacity/box-shadow/background-color only, and use the token easings.
- Reduced motion collapses all animation/transition durations globally; opacity-only comprehension cues may remain.

## Accessibility and constraints

- Focus is a 2px solid {colors.focus} outline at 2px offset (`:focus-visible`), never removed.
- Body text targets WCAG AA (4.5:1); large display text at least 3:1. Secondary text on coloured surfaces is tinted from that surface's foreground, never gray-on-gray.
- Touch targets: 48px buttons/inputs, 44px nav actions and FAQ summaries.
- Print styles hide header, footer and toolbars; documents print on cotton with no shadows.
- No inline styles or handlers (strict CSP), no external fonts/images/scripts beyond the configured Turnstile and workers.dev origins.
- No testimonials, logo walls or customer-satisfaction claims on the landing page (test-enforced), and no legal claim may be added to UI copy without an entry in `CLAIMS.md` with an official source. Vailmoot is not legal advice and does not guarantee compliance.

## Do / Don't

- Do tint secondary text from the surface hue; don't ship gray text on coloured bands.
- Do keep one coral accent voice; don't introduce a second accent hue.
- Do label illustrative data as illustrative; don't present sample figures as customers.
- Don't add an eyebrow/kicker above headings, a brand mark, emoji icons, or gradient text.
- Don't copy a reference site's brand colours wholesale — borrow its layout patterns and re-express them in this palette (as done with the JustTip-inspired landing structure).
