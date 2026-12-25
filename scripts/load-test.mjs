#!/usr/bin/env node
/**
 * EFVS Academy load/stress test — dependency-free concurrency runner.
 *
 * Targets: 500+ concurrent workers, page p95 < 3000 ms, API p95 < 1000 ms.
 * Fetch measures full HTTP response bodies, NOT browser rendering or media.
 *
 * Usage: node scripts/load-test.mjs --scenario=pages|api|mixed [--require-full-profile]
 * Env: BASE_URL (default http://localhost:3000), TOKEN (Firebase ID token),
 * CONCURRENCY (50), DURATION (30 seconds per group), REQUEST_TIMEOUT_MS (10000),
 * MAX_REQUESTS (100000 per group), COURSE_ID, LESSON_ID (quiz), ENROLLMENT_ID,
 * PROGRESS_LESSON_ID (disposable non-assessment lesson).
 * Remote execution requires ALLOW_REMOTE_LOAD_TEST=true after separate approval.
 * Progress POST requires ALLOW_PROGRESS_WRITES=true and disposable staging data;
 * it sets completed=false and recalculates enrollment progress. Never use real learners.
 * --require-full-profile requires all endpoints, writes, and concurrency >= 500.
 * Missing optional fixtures are reported as reduced coverage, not full acceptance.
 * Tokens, cookies, response bodies, and learner identifiers are never printed.
 */

const PAGE_BUDGET_MS = 3000;
const API_BUDGET_MS = 1000;
let interrupted = false;
const controller = new AbortController();

function integerSetting(name, fallback, maximum) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new Error(`${name} must be an integer between 1 and ${maximum}`);
  }
  return value;
}

function configuration() {
  const base = new URL(process.env.BASE_URL || "http://localhost:3000");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (!["http:", "https:"].includes(base.protocol) || base.username || base.password ||
      base.pathname !== "/" || base.search || base.hash) {
    throw new Error("BASE_URL must be an HTTP(S) origin without credentials, path, query, or fragment");
  }
  if (!local && (base.protocol !== "https:" || process.env.ALLOW_REMOTE_LOAD_TEST !== "true")) {
    throw new Error("Remote tests require HTTPS and ALLOW_REMOTE_LOAD_TEST=true after explicit approval");
  }
  const scenario = process.argv.find((arg) => arg.startsWith("--scenario="))?.slice(11) || "mixed";
  const knownArgs = process.argv.slice(2).every((arg) => arg === "--require-full-profile" || arg === `--scenario=${scenario}`);
  if (!knownArgs || !["pages", "api", "mixed"].includes(scenario)) throw new Error("Invalid scenario or argument");
  const config = {
    origin: base.origin,
    concurrency: integerSetting("CONCURRENCY", 50, 10000),
    duration: integerSetting("DURATION", 30, 86400),
    timeout: integerSetting("REQUEST_TIMEOUT_MS", 10000, 300000),
    maxRequests: integerSetting("MAX_REQUESTS", 100000, 1000000),
    token: process.env.TOKEN || "",
    courseId: process.env.COURSE_ID || "",
    lessonId: process.env.LESSON_ID || "",
    enrollmentId: process.env.ENROLLMENT_ID || "",
    progressLessonId: process.env.PROGRESS_LESSON_ID || "",
    writes: process.env.ALLOW_PROGRESS_WRITES === "true",
    full: process.argv.includes("--require-full-profile"),
    scenario,
  };
  for (const key of ["courseId", "lessonId", "enrollmentId", "progressLessonId"]) {
    if (config[key] && (config[key].length > 120 || config[key].includes("/"))) throw new Error(`Invalid ${key}`);
  }
  if (config.token && /[\r\n;]/.test(config.token)) throw new Error("Invalid TOKEN format");
  if (config.writes && (!config.token || !config.courseId || !config.enrollmentId || !config.progressLessonId)) {
    throw new Error("Progress writes require TOKEN, COURSE_ID, ENROLLMENT_ID, and PROGRESS_LESSON_ID");
  }
  if (config.full && (scenario !== "mixed" || config.concurrency < 500 || !config.writes || !config.lessonId)) {
    throw new Error("Full profile requires mixed, CONCURRENCY >= 500, quiz fixture, and enabled progress writes with all fixtures");
  }
  return config;
}

function endpoints(config) {
  const pages = [
    { name: "home", path: "/", budget: PAGE_BUDGET_MS },
    { name: "catalog-page", path: "/pricing", budget: PAGE_BUDGET_MS },
  ];
  const api = [{ name: "catalog-api", path: "/api/catalog/courses", budget: API_BUDGET_MS, json: true }];
  if (config.token) {
    pages.push({ name: "portal-catalog", path: "/portal/courses", budget: PAGE_BUDGET_MS, auth: true });
    if (config.courseId) pages.push({ name: "course-page", path: `/portal/courses/${encodeURIComponent(config.courseId)}`, budget: PAGE_BUDGET_MS, auth: true });
    if (config.lessonId) api.push({ name: "quiz-get", path: `/api/lms/quiz?lessonId=${encodeURIComponent(config.lessonId)}`, budget: API_BUDGET_MS, json: true, auth: true });
  }
  if (config.writes) api.push({
    name: "progress-post", path: "/api/lms/progress", budget: API_BUDGET_MS, json: true, auth: true,
    body: JSON.stringify({ lessonId: config.progressLessonId, courseId: config.courseId, enrollmentId: config.enrollmentId, completed: false }),
  });
  return { pages, api };
}

async function timed(config, endpoint) {
  const headers = {};
  if (endpoint.auth) {
    headers.Authorization = `Bearer ${config.token}`;
    if (!endpoint.json) headers.Cookie = `__session=${config.token}`;
  }
  if (endpoint.body) headers["Content-Type"] = "application/json";
  const response = await fetch(`${config.origin}${endpoint.path}`, {
    method: endpoint.body ? "POST" : "GET", headers, body: endpoint.body,
    redirect: "manual", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(config.timeout)]),
  });
  const body = await response.text();
  if (!response.ok) return `http-${response.status}`;
  if (endpoint.json) {
    if (!response.headers.get("content-type")?.includes("application/json")) return "invalid-content-type";
    try {
      const payload = JSON.parse(body);
      if (!payload || typeof payload !== "object" || payload.error || payload.data == null) return "invalid-api-response";
    } catch {
      return "invalid-json";
    }
  } else if (!response.headers.get("content-type")?.includes("text/html") || !body.trim()) {
    return "invalid-page-response";
  }
  return null;
}

function percentile(sorted, percent) {
  return sorted.length ? Math.round(sorted[Math.ceil(sorted.length * percent / 100) - 1] * 100) / 100 : null;
}

async function runScenario(config, name, jobs) {
  console.log(`\n${name}: ${config.concurrency} workers, ${config.duration}s maximum, ${config.maxRequests} request cap`);
  const stats = jobs.map((endpoint) => ({ endpoint, latencies: [], errors: {} }));
  const started = performance.now();
  const deadline = started + config.duration * 1000;
  let requests = 0;
  await Promise.all(Array.from({ length: config.concurrency }, async () => {
    while (!interrupted && performance.now() < deadline && requests < config.maxRequests) {
      const row = stats[requests++ % stats.length];
      const start = performance.now();
      let error;
      try {
        error = await timed(config, row.endpoint);
      } catch (failure) {
        error = failure.name === "TimeoutError" ? "timeout" : "request-failed";
      }
      if (error) row.errors[error] = (row.errors[error] || 0) + 1;
      else row.latencies.push(performance.now() - start);
    }
  }));
  const elapsedSeconds = (performance.now() - started) / 1000;
  const results = stats.map(({ endpoint, latencies, errors }) => {
    latencies.sort((a, b) => a - b);
    const failures = Object.values(errors).reduce((total, count) => total + count, 0);
    const total = latencies.length + failures;
    const p95 = percentile(latencies, 95);
    return {
      endpoint: endpoint.name, requests: total, ok: latencies.length, errors: failures,
      errorRate: total ? failures / total : 1,
      p50Ms: percentile(latencies, 50), p95Ms: p95, p99Ms: percentile(latencies, 99),
      maxMs: latencies.length ? Math.round(latencies.at(-1) * 100) / 100 : null,
      pass: latencies.length > 0 && p95 < endpoint.budget && failures / total < 0.01,
      errorCounts: errors,
    };
  });
  console.table(results.map((row) => ({ ...row, errorCounts: JSON.stringify(row.errorCounts) })));
  console.log(`Elapsed ${elapsedSeconds.toFixed(2)}s; ${(requests / elapsedSeconds).toFixed(1)} requests/s; cap reached: ${requests >= config.maxRequests}`);
  return results.every((row) => row.pass);
}

async function main() {
  const config = configuration();
  const groups = endpoints(config);
  console.log(`Target ${config.origin}; HTTP-only measurements, not browser page-load acceptance.`);
  console.log(`Coverage: ${Object.values(groups).flat().map((endpoint) => endpoint.name).join(", ")}; selected: ${config.scenario}`);
  if (!config.full) console.log("Partial/smoke profile only; this run cannot establish full proposal performance acceptance.");
  if (config.writes) console.log("WARNING: progress writes enabled; disposable fixtures only. Completion is set to false and recalculated.");
  const results = [];
  for (const [name, jobs] of Object.entries(groups)) {
    if (config.scenario === name || config.scenario === "mixed") results.push(await runScenario(config, name, jobs));
  }
  console.log(interrupted ? "Interrupted; FAILED" : results.every(Boolean) ? "Selected HTTP checks PASSED; browser/per-user UAT remains separate." : "FAILED: latency, HTTP, or error-rate target missed.");
  process.exitCode = !interrupted && results.length > 0 && results.every(Boolean) ? 0 : 1;
}

process.once("SIGINT", () => { interrupted = true; controller.abort(); });
await main().catch((error) => { console.error(`Load test failed: ${error instanceof Error ? error.message : "runner error"}`); process.exitCode = 1; });
