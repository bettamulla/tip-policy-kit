import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..", "frontend");
const htmlFiles = readdirSync(root).filter((file) => file.endsWith(".html"));
const jsFiles = readdirSync(path.join(root, "js")).map((file) => `js/${file}`);

function read(relative) {
  return readFileSync(path.join(root, relative), "utf8");
}

function stripRootBlock(css) {
  const start = css.indexOf(":root");
  assert.notEqual(start, -1, "CSS declares a :root token block");
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(0, start) + css.slice(i + 1);
    }
  }
  throw new Error("Unclosed :root block");
}

test("all HTML pages use en-GB, viewport, stylesheet and accessible structure", () => {
  assert.deepEqual(htmlFiles.sort(), [
    "404.html",
    "cancel.html",
    "consult.html",
    "consultations.html",
    "dashboard.html",
    "index.html",
    "login.html",
    "onboarding.html",
    "policies.html",
    "privacy.html",
    "success.html",
    "summary.html",
    "terms.html",
  ]);
  for (const file of htmlFiles) {
    const html = read(file);
    assert.match(html, /<html lang="en-GB">/, file);
    assert.match(html, /name="viewport"/, file);
    assert.match(html, /<title>.+<\/title>/, file);
    assert.match(html, /href="(?:\.\/|\/)?css\/main\.css"/, file);
    assert.match(html, /<main/, file);
    assert.match(html, /<footer/, file);
    assert.doesNotMatch(
      html,
      /style="|on(?:click|load|submit|error)="/i,
      `${file} must not use inline styles or handlers (strict CSP)`,
    );
    assert.doesNotMatch(html, /class="eyebrow"|brand-mark/, `${file} carries no eyebrow or invented mark`);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `${file} has exactly one h1`);
    for (const match of html.matchAll(/<img [^>]*>/g)) {
      assert.match(match[0], /alt="/, `${file} images have alt text`);
    }
    for (const match of html.matchAll(/<(input|select|textarea)\b([^>]*)>/g)) {
      const attrs = match[2] ?? "";
      if (/type="hidden"/.test(attrs)) continue;
      const id = /id="([^"]+)"/.exec(attrs)?.[1];
      const wrapped = html.slice(Math.max(0, match.index - 400), match.index).includes("<label");
      assert.ok(
        (id && html.includes(`for="${id}"`)) || wrapped,
        `${file}: ${match[1]} ${id ?? ""} has an associated label`,
      );
    }
    for (const match of html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)) {
      assert.ok(match[1].trim().length > 0, `${file}: buttons have accessible names`);
    }
  }
});

test("all local asset and page links resolve", () => {
  for (const file of htmlFiles) {
    const html = read(file);
    const refs = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((match) => match[1]);
    for (const ref of refs) {
      if (ref.startsWith("http") || ref.startsWith("#") || ref.startsWith("mailto:")) continue;
      const clean = ref.split("#")[0].split("?")[0];
      if (!clean) continue;
      assert.ok(existsSync(path.join(root, clean.replace(/^\//, ""))), `${file} -> ${ref}`);
    }
  }
});

test("landing page covers price, 2027 changes, audience and legal disclaimer", () => {
  const index = read("index.html");
  assert.match(index, /£29/);
  assert.match(index, /1 January 2027/);
  assert.match(index, /Employment Rights Act 2025/);
  assert.match(index, /cafés/i);
  assert.match(index, /hair salons/i);
  assert.match(index, /not a legal advisory service/i);
  assert.match(index, /https:\/\/www\.gov\.uk\//);
  assert.match(index, /Acas/);
  assert.match(index, /data-purchase-cta/);
  assert.doesNotMatch(index, /testimonial|logo wall|customers love/i);
});

test("privacy and terms address feedback handling and compliance disclaimers", () => {
  const privacy = read("privacy.html");
  const terms = read("terms.html");
  assert.match(privacy, /Raw individual feedback is never made publicly available/i);
  assert.match(privacy, /three years/i);
  assert.match(terms, /do(?:es)? not guarantee\s+compliance/i);
  assert.match(terms, /genuine consultation/i);
});

test("mobile-first responsiveness, touch targets and print support", () => {
  const css = read("css/main.css");
  assert.match(css, /--container: \d+rem/, "container is capped in rem, not a fixed pixel width");
  assert.match(css, /--gutter: clamp\(/, "gutters adapt to viewport");
  assert.match(css, /\.btn \{[^}]*min-height: 48px/s, "buttons meet the 44px touch target");
  assert.match(css, /\.field input[\s\S]{0,400}?min-height: 48px/, "inputs meet the 44px touch target");
  assert.doesNotMatch(css, /100vw/, "no viewport-width layout that can cause horizontal scroll");
  assert.match(css, /@media print/, "documents have a print stylesheet");
  assert.match(css, /prefers-reduced-motion/);
  for (const file of htmlFiles) {
    assert.match(
      read(file),
      /name="viewport" content="width=device-width, initial-scale=1"/,
      `${file} scales on mobile`,
    );
  }
});

test("public config and scripts contain no secrets", () => {
  const config = read("js/config.js");
  assert.match(config, /paymentLinkUrl:\s*""/);
  for (const file of [...htmlFiles, ...jsFiles]) {
    const content = read(file);
    assert.doesNotMatch(content, /sk_live_|whsec_|rk_live_|ghp_/, file);
  }
});

test("stylesheet keeps the Hallmark floor: tokens, no slop transitions, reduced motion", () => {
  const css = read("css/main.css");
  assert.match(css.split("\n")[0], /^\/\* Hallmark · /, "the stamp is the first line");
  assert.match(css, /overflow-x: clip/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /:focus-visible/);
  assert.doesNotMatch(css, /transition:\s*all/);
  assert.doesNotMatch(css, /animation[^;]*(width|height|top|left)\s*:/);
  assert.match(css, /minmax\(0, 1fr\)/);

  const outsideTokens = stripRootBlock(css).replace(/@font-face \{[^}]*\}/g, "");
  assert.doesNotMatch(outsideTokens, /#[0-9a-f]{3,8}\b/i, "no literal hex colours outside :root");
  assert.doesNotMatch(outsideTokens, /\b(?:rgba?|hsla?)\(/i, "no literal rgb/hsl colours outside :root");
  assert.doesNotMatch(outsideTokens, /font-family:\s+(?!var\()/i, "fonts come from tokens");

  const headers = read("_headers");
  assert.match(headers, /Content-Security-Policy:/);
  assert.match(headers, /X-Content-Type-Options: nosniff/);
  assert.match(headers, /X-Frame-Options: DENY/);
});

test("payment-required errors offer a checkout button", () => {
  const api = read("js/api.js");
  assert.match(api, /showPaymentRequired/);
  assert.match(api, /\/api\/payments\/link/);
  for (const page of ["js/consultations.js", "js/dashboard.js", "js/policies.js", "js/summary.js"]) {
    const src = read(page);
    assert.match(src, /PAYMENT_REQUIRED/, page);
    assert.match(src, /showPaymentRequired/, page);
  }
});

test("outcome saving preserves other editors and publish warns about unsaved text", () => {
  const src = read("js/summary.js");
  assert.match(src, /button\.textContent = "Saved"/);
  assert.match(src, /unsaved outcome text will be lost/);
  assert.match(src, /OUTCOME_THEMES/);
  assert.match(src, /saved\[theme\]/);
  assert.match(src, /Publish responses to staff/);
  assert.match(src, /outcomes_published_at/);
  assert.match(src, /addEventListener\("input"/);
  assert.match(src, /button\.disabled = false/);
});

test("dashboard offers a PDF export alongside JSON", () => {
  const src = read("js/dashboard.js");
  assert.match(src, /format=pdf/);
  const html = read("dashboard.html");
  assert.match(html, /Export PDF report/);
});
