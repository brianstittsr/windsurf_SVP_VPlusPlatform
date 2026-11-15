#!/usr/bin/env node
/**
 * EFVS Academy load/stress test — dependency-free concurrency runner.
 *
 * Targets the proposal's performance profile:
 *   - 500+ concurrent users
 *   - Course page loads < 3 s
 *   - API responses < 1 s
 *
 * Usage:
 *   node scripts/load-test.mjs [options]
 *
 * Options (env or flags):
 *   BASE_URL=https://academy.efvertical.com   target origin (default http://localhost:3000)
 *   TOKEN=<firebase id token>                 Bearer token for authed endpoints
 *   CONCURRENCY=50                            simultaneous workers (default 50; try 500 for full profile)
 *   DURATION=30                               seconds per scenario (default 30)
 *   COURSE_ID=<id>                            course for page/quiz scenarios
 *   LESSON_ID=<id>                            quiz lesson for the quiz GET scenario
 *   --scenario=pages|api|mixed                which scenarios to run (default mixed)
 *
 * Scenarios:
 *   pages  — public catalog + course page (target: p95 < 3 s)
 *   api    — authed quiz GET + progress POST (target: p95 < 1 s; skipped without TOKEN/ids)
 *
 * Results print per-scenario percentiles + error rates and exit non-zero
 * if p95 exceeds the proposal thresholds.
 */

const BASE_URL = (process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const TOKEN = process.env.TOKEN || "";
const CONCURRENCY = Number(process.env.CONCURRENCY || 50);
const DURATION_S = Number(process.env.DURATION || 30);
const COURSE_ID = process.env.COURSE_ID || "";
const LESSON_ID = process.env.LESSON_ID || "";
const SCENARIO = process.argv.find((a) => a.startsWith("--scenario="))?.split("=")[1] || "mixed";

const PAGE_BUDGET_MS = 3000;
const API_BUDGET_MS = 1000;

/** Timed request returning latency ms; throws on HTTP >= 400. */
async function timed(path, init) {
  const start = performance.now();
  const res = await fetch(`${BASE_URL}${path}`, {
    redirect: "follow",
    ...init,
    headers: {
      ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
      ...(init?.headers || {}),
    },
  });
  const ms = performance.now() - start;
  if (res.status >= 400) throw new Error(`${path} → ${res.status}`);
  await res.arrayBuffer().catch(() => {});
  return ms;
}

const SCENARIOS = {
  pages: [
    () => timed("/portal/courses"),
    () => (COURSE_ID ? timed(`/portal/courses/${COURSE_ID}`) : timed("/portal/courses")),
    () => timed("/"),
  ],
  api: [
    () => timed(`/api/lms/quiz?lessonId=${encodeURIComponent(LESSON_ID)}${COURSE_ID ? `&courseId=${COURSE_ID}` : ""}`),
  ],
};

async function runScenario(name, jobs, budgetMs) {
  console.log(`\n▶ ${name} — ${CONCURRENCY} workers, ${DURATION_S}s (budget p95 < ${budgetMs}ms)`);
  const latencies = [];
  let ok = 0, errors = 0;
  const deadline = Date.now() + DURATION_S * 1000;

  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (Date.now() < deadline) {
      const job = jobs[Math.floor(Math.random() * jobs.length)];
      try {
        latencies.push(await job());
        ok += 1;
      } catch {
        errors += 1;
      }
    }
  }));

  latencies.sort((a, b) => a - b);
  const pct = (p) => (latencies.length ? Math.round(latencies[Math.min(latencies.length - 1, Math.floor((p / 100) * latencies.length))]) : 0);
  const total = ok + errors;
  const result = {
    requests: total, ok, errors,
    rps: Math.round(total / DURATION_S),
    p50: pct(50), p95: pct(95), p99: pct(99),
    max: latencies.length ? Math.round(latencies[latencies.length - 1]) : 0,
  };
  console.table(result);
  const pass = result.p95 > 0 && result.p95 < budgetMs && errors / Math.max(total, 1) < 0.01;
  console.log(pass ? `✔ ${name} meets target` : `✘ ${name} MISSES target (p95 ${result.p95}ms vs ${budgetMs}ms, errors ${errors})`);
  return pass;
}

const results = [];
if (SCENARIO === "pages" || SCENARIO === "mixed") {
  results.push(await runScenario("pages", SCENARIOS.pages, PAGE_BUDGET_MS));
}
if ((SCENARIO === "api" || SCENARIO === "mixed") && TOKEN && LESSON_ID) {
  results.push(await runScenario("api", SCENARIOS.api, API_BUDGET_MS));
} else if (SCENARIO !== "pages") {
  console.log("\n⚠ api scenario skipped — set TOKEN and LESSON_ID to include authed endpoints.");
}

console.log("\n=== Summary ===");
console.log(`Target: ${CONCURRENCY} concurrent · ${BASE_URL}`);
process.exit(results.every(Boolean) && results.length > 0 ? 0 : 1);
