#!/usr/bin/env node
// Deterministic change review for tip-policy-kit.
//
// Detects changed files, scans for committed secrets, checks branch naming
// conventions, runs typecheck/lint/test, and emits a markdown review report.
//
// Runs locally and in GitHub Actions. In CI it writes the report to
// $GITHUB_STEP_SUMMARY and, when a pull request can be identified, posts it as
// a PR comment. No LLM or external API key is required.

import { execFileSync, execSync } from "node:child_process";
import { readFileSync, appendFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const MAIN_BRANCHES = ["main", "master"];
const NPM = "npm";

// Secrets / credentials that must never be committed. Values are patterns,
// not actual secrets, so this file itself is safe to commit.
const SECRET_PATTERNS = [
  /sk_live_[A-Za-z0-9]{24,}/, // Stripe live secret key
  /whsec_[A-Za-z0-9]{24,}/, // Stripe webhook secret
  /rk_live_[A-Za-z0-9]{24,}/, // Stripe restricted key
  /ghp_[A-Za-z0-9]{20,}/, // GitHub personal access token
  /github_pat_[A-Za-z0-9_]{40,}/, // GitHub fine-grained PAT
  /sk-[A-Za-z0-9]{20,}/, // generic sk- provider key
  /CLOUDFLARE_API_TOKEN\s*=\s*\S+/,
  /CLOUDFLARE_ACCOUNT_ID\s*=\s*\S+/,
  /STRIPE_SECRET_KEY\s*=\s*\S+/,
  /STRIPE_WEBHOOK_SECRET\s*=\s*\S+/,
  /SESSION_SECRET\s*=\s*\S+/,
  /EMAIL_API_KEY\s*=\s*\S+/,
  /TURNSTILE_SECRET_KEY\s*=\s*["'][A-Za-z0-9_-]{24,}["']/,
  /CRON_SECRET\s*=\s*\S+/,
];

// Files that must never be committed (they hold local-only secrets/config).
const FORBIDDEN_COMMITTED_FILES = [".env", ".dev.vars"];

const RESULTS = { checks: [], findings: [] };

function check(name, ok, detail = "") {
  RESULTS.checks.push({ name, ok, detail });
  if (!ok) RESULTS.findings.push({ name, severity: "error", detail });
}

function finding(name, severity, detail) {
  RESULTS.findings.push({ name, severity, detail });
}

function run(cmd, args = [], { input } = {}) {
  const useShell = process.platform === "win32";
  try {
    const stdout = execFileSync(cmd, args, {
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
      input,
      shell: useShell,
    });
    return { ok: true, stdout, stderr: "" };
  } catch (err) {
    return {
      ok: false,
      stdout: err.stdout ? err.stdout.toString() : "",
      stderr: err.stderr ? err.stderr.toString() : String(err),
    };
  }
}

function git(args, { throwOnFail = false } = {}) {
  const result = run("git", args);
  if (!result.ok && throwOnFail) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  }
  return result;
}

function currentBranch() {
  const r = git(["rev-parse", "--abbrev-ref", "HEAD"]);
  return r.ok ? r.stdout.trim() : null;
}

function baseRef() {
  // Prefer the merge-base with main/master so we review everything since the
  // branch diverged from the default branch.
  for (const branch of MAIN_BRANCHES) {
    const r = git(["merge-base", "HEAD", branch]);
    if (r.ok && r.stdout.trim()) return r.stdout.trim();
    const remote = git(["merge-base", "HEAD", `origin/${branch}`]);
    if (remote.ok && remote.stdout.trim()) return remote.stdout.trim();
  }
  // Fall back to the parent of HEAD.
  const r = git(["rev-parse", "HEAD~1"]);
  return r.ok ? r.stdout.trim() : null;
}

function changedFiles(base) {
  if (!base) return [];
  const r = git(["diff", "--name-only", base, "HEAD"]);
  return r.ok
    ? r.stdout.trim().split("\n").filter(Boolean).map((f) => f.trim())
    : [];
}

function trackedFiles() {
  const r = git(["ls-files"]);
  return r.ok ? r.stdout.trim().split("\n").filter(Boolean) : [];
}

function scanSecrets(files) {
  const hits = [];
  for (const file of files) {
    let content;
    try {
      content = readFileSync(path.join(ROOT, file), "utf8");
    } catch {
      continue; // deleted or unreadable file
    }
    for (const pattern of SECRET_PATTERNS) {
      const match = content.match(pattern);
      if (match) {
        hits.push({ file, pattern: pattern.source, match: match[0] });
      }
    }
  }
  return hits;
}

function checkForbiddenCommitted(files) {
  const hits = [];
  for (const file of files) {
    const base = path.basename(file);
    if (FORBIDDEN_COMMITTED_FILES.includes(base)) hits.push(file);
    if (base.startsWith(".env") && base !== ".env.example") hits.push(file);
  }
  return hits;
}

function categorize(files) {
  const categories = {
    worker: [],
    frontend: [],
    migrations: [],
    tests: [],
    configs: [],
    docs: [],
    ci: [],
    other: [],
  };
  for (const file of files) {
    if (file.startsWith("worker/src/") || file.startsWith("worker/lib/")) {
      categories.worker.push(file);
    } else if (file.startsWith("worker/migrations/")) {
      categories.migrations.push(file);
    } else if (file.startsWith("worker/test/") || file.startsWith("tests/")) {
      categories.tests.push(file);
    } else if (file.startsWith("frontend/")) {
      categories.frontend.push(file);
    } else if (file.startsWith(".github/workflows/")) {
      categories.ci.push(file);
    } else if (
      file.startsWith(".github/") ||
      file === "package.json" ||
      file === "tsconfig.json" ||
      file === "vitest.config.ts" ||
      file.startsWith("worker/") && (file === "wrangler.toml" || file === "vitest.config.ts")
    ) {
      categories.configs.push(file);
    } else if (file.startsWith("docs/")) {
      categories.docs.push(file);
    } else {
      categories.other.push(file);
    }
  }
  return categories;
}

function runVerification() {
  const typecheck = run(NPM, ["run", "typecheck"]);
  check("typecheck", typecheck.ok, typecheck.ok ? "passed" : typecheck.stderr.split("\n").slice(0, 8).join("\n"));

  const lint = run(NPM, ["run", "lint"]);
  check("lint", lint.ok, lint.ok ? "passed" : lint.stderr.split("\n").slice(0, 8).join("\n"));

  const test = run(NPM, ["run", "test"]);
  check("tests", test.ok, test.ok ? "passed" : test.stderr.split("\n").slice(0, 12).join("\n"));
}

function checkBranchConventions(branch) {
  if (!branch) {
    check("branch naming", false, "could not determine current branch");
    return;
  }
  if (MAIN_BRANCHES.includes(branch)) {
    check("branch naming", true, `on default branch ${branch}`);
    return;
  }
  const taskPattern = /^task\/\d+-[a-z0-9]+(-[a-z0-9]+)*$/;
  const ok = taskPattern.test(branch);
  check(
    "branch naming",
    ok,
    ok ? `conventional task branch: ${branch}` : `non-conventional branch: ${branch} (expected task/NN-<slug>)`,
  );
}

function buildReport(base, files, branch) {
  const categories = categorize(files);
  const secretHits = scanSecrets(files);
  const forbiddenHits = checkForbiddenCommitted(files);

  if (secretHits.length) {
    for (const hit of secretHits) {
      finding("committed secret", "critical", `${hit.file}: possible secret matched ${hit.pattern}`);
    }
  }
  if (forbiddenHits.length) {
    for (const file of forbiddenHits) {
      finding("committed secret/config file", "critical", `${file} must not be committed`);
    }
  }

  const lines = [];
  lines.push("# Automated review report");
  lines.push("");
  lines.push(`- Base ref: \`${base || "(none)"}\``);
  lines.push(`- Branch: \`${branch || "(unknown)"}\``);
  lines.push(`- Changed files: ${files.length}`);
  lines.push("");

  lines.push("## Changed files by category");
  lines.push("");
  for (const [category, categoryFiles] of Object.entries(categories)) {
    if (categoryFiles.length === 0) continue;
    lines.push(`### ${category}`);
    for (const file of categoryFiles) lines.push(`- \`${file}\``);
    lines.push("");
  }

  lines.push("## Verification");
  lines.push("");
  for (const check of RESULTS.checks) {
    lines.push(`- ${check.ok ? "[PASS]" : "[FAIL]"} ${check.name}${check.detail ? ` — ${check.detail}` : ""}`);
  }
  lines.push("");

  lines.push("## Findings");
  lines.push("");
  if (RESULTS.findings.length === 0) {
    lines.push("No findings. Changes look clean.");
  } else {
    for (const finding of RESULTS.findings) {
      lines.push(`- [${finding.severity.toUpperCase()}] ${finding.name}: ${finding.detail}`);
    }
  }
  lines.push("");

  const failed = RESULTS.checks.filter((c) => !c.ok).length;
  const critical = RESULTS.findings.filter((f) => f.severity === "critical").length;
  const errors = RESULTS.findings.filter((f) => f.severity === "error").length;
  lines.push(`## Summary`);
  lines.push("");
  lines.push(`- Failed checks: ${failed}`);
  lines.push(`- Critical findings: ${critical}`);
  lines.push(`- Error findings: ${errors}`);
  lines.push("");
  lines.push(`> Generated by \`.github/scripts/review-changes.mjs\` — deterministic, no LLM.`);

  return lines.join("\n");
}

function writeStepSummary(report) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    try {
      appendFileSync(summaryPath, report + "\n");
    } catch {
      // non-fatal
    }
  }
}

function postPrComment(report) {
  const prNumber = process.env.PR_NUMBER;
  if (!prNumber) return;
  try {
    execFileSync("gh", ["pr", "comment", prNumber, "--body-file", "-"], {
      input: report,
      encoding: "utf8",
      stdio: ["pipe", "inherit", "inherit"],
    });
  } catch (err) {
    // non-fatal: GITHUB_TOKEN may lack permission or gh may not be installed
    console.warn("PR comment not posted (gh unauthenticated or not installed)");
  }
}

function main() {
  const args = process.argv.slice(2);
  const baseArg = args.includes("--base")
    ? args[args.indexOf("--base") + 1]
    : null;

  const branch = currentBranch();
  const base = baseArg || baseRef();
  const files = changedFiles(base);

  runVerification();
  checkBranchConventions(branch);

  const report = buildReport(base, files, branch);
  console.log(report);

  writeStepSummary(report);

  if (process.env.CI === "true") postPrComment(report);

  const hasFailures =
    RESULTS.checks.some((c) => !c.ok) ||
    RESULTS.findings.some((f) => f.severity === "critical");
  process.exit(hasFailures ? 1 : 0);
}

main();
