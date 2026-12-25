import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";

interface RunResult { code: number | null; output: string }
type Handler = (request: IncomingMessage, response: ServerResponse) => void;
const runner = fileURLToPath(new URL("../scripts/load-test.mjs", import.meta.url));

function run(origin: string, settings: Record<string, string> = {}, args: string[] = ["--scenario=api"]): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [runner, ...args], {
      env: {
        ...process.env, BASE_URL: origin, CONCURRENCY: "1", DURATION: "1", MAX_REQUESTS: "3",
        REQUEST_TIMEOUT_MS: "3000", TOKEN: "", COURSE_ID: "", LESSON_ID: "", ENROLLMENT_ID: "",
        PROGRESS_LESSON_ID: "", ALLOW_REMOTE_LOAD_TEST: "", ALLOW_PROGRESS_WRITES: "", ...settings,
      },
      timeout: 10000,
    });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    child.stderr.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    child.on("error", reject);
    child.on("close", (code: number | null) => { resolve({ code, output }); });
  });
}

async function withServer(handler: Handler, execute: (origin: string) => Promise<void>): Promise<void> {
  const server = createServer(handler);
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try {
    await execute(`http://127.0.0.1:${address.port}`);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => { server.close((error) => { if (error) reject(error); else resolve(); }); });
  }
}

function json(response: ServerResponse, payload: unknown = { data: [] }): void {
  response.writeHead(200, { "Content-Type": "application/json" });
  response.end(JSON.stringify(payload));
}

test("load runner rejects invalid and unsafe configuration before traffic", async () => {
  let requests = 0;
  await withServer((_request, response) => { requests++; json(response); }, async (origin) => {
    const results = await Promise.all([
      run(origin, { CONCURRENCY: "0" }),
      run(origin, { DURATION: "NaN" }),
      run(origin, { ALLOW_PROGRESS_WRITES: "true" }),
      run(origin, {}, ["--scenario=unknown"]),
      run(origin, {}, ["--scenario=mixed", "--require-full-profile"]),
      run("https://load-test.invalid"),
    ]);
    for (const result of results) assert.equal(result.code, 1, result.output);
    assert.equal(requests, 0);
  });
});

test("load runner defaults to read-only API coverage and keeps tokens out of public requests/logs", async () => {
  const observed: Array<{ method: string | undefined; url: string | undefined; auth: string | undefined }> = [];
  await withServer((request, response) => {
    observed.push({ method: request.method, url: request.url, auth: request.headers.authorization });
    json(response);
  }, async (origin) => {
    const result = await run(origin, { TOKEN: "synthetic-secret-token", LESSON_ID: "quiz", MAX_REQUESTS: "2" });
    assert.equal(result.code, 0, result.output);
    assert.deepEqual(observed, [
      { method: "GET", url: "/api/catalog/courses", auth: undefined },
      { method: "GET", url: "/api/lms/quiz?lessonId=quiz", auth: "Bearer synthetic-secret-token" },
    ]);
    assert.ok(!result.output.includes("synthetic-secret-token"));
    assert.match(result.output, /Partial\/smoke profile/);
  });
});

test("load runner sends only the explicitly enabled disposable progress payload", async () => {
  let body = "";
  let progressAuth: string | undefined;
  await withServer((request, response) => {
    if (request.method === "POST") {
      progressAuth = request.headers.authorization;
      request.on("data", (chunk: Buffer) => { body += chunk.toString(); });
      request.on("end", () => { json(response, { data: { isCompleted: false } }); });
    } else json(response);
  }, async (origin) => {
    const result = await run(origin, {
      TOKEN: "synthetic-token", COURSE_ID: "course", LESSON_ID: "quiz", ENROLLMENT_ID: "enrollment",
      PROGRESS_LESSON_ID: "disposable-text", ALLOW_PROGRESS_WRITES: "true",
    });
    assert.equal(result.code, 0, result.output);
    assert.equal(progressAuth, "Bearer synthetic-token");
    assert.deepEqual(JSON.parse(body), { courseId: "course", lessonId: "disposable-text", enrollmentId: "enrollment", completed: false });
  });
});

test("load runner supplies the navigation cookie only for protected pages", async () => {
  const observed: Array<{ url: string | undefined; cookie: string | undefined }> = [];
  await withServer((request, response) => {
    observed.push({ url: request.url, cookie: request.headers.cookie });
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end("<html><body>Fixture page</body></html>");
  }, async (origin) => {
    const result = await run(origin, { TOKEN: "synthetic-token", COURSE_ID: "course", MAX_REQUESTS: "4" }, ["--scenario=pages"]);
    assert.equal(result.code, 0, result.output);
    assert.deepEqual(observed, [
      { url: "/", cookie: undefined }, { url: "/pricing", cookie: undefined },
      { url: "/portal/courses", cookie: "__session=synthetic-token" },
      { url: "/portal/courses/course", cookie: "__session=synthetic-token" },
    ]);
  });
});

test("load runner rejects redirects instead of timing the sign-in destination", async () => {
  let destinationHits = 0;
  await withServer((request, response) => {
    if (request.url === "/sign-in") destinationHits++;
    response.writeHead(302, { Location: "/sign-in" });
    response.end();
  }, async (origin) => {
    const result = await run(origin, { MAX_REQUESTS: "1" });
    assert.equal(result.code, 1, result.output);
    assert.match(result.output, /http-302/);
    assert.equal(destinationHits, 0);
  });
});

test("load runner includes full body download time in latency budgets", async () => {
  await withServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.flushHeaders();
    setTimeout(() => { response.end('{"data":[]}'); }, 1100);
  }, async (origin) => {
    const result = await run(origin, { MAX_REQUESTS: "1" });
    assert.equal(result.code, 1, result.output);
    assert.match(result.output, /latency, HTTP, or error-rate target missed/);
  });
});

test("load runner aborts stalled requests and reports timeout failures", async () => {
  await withServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.flushHeaders();
  }, async (origin) => {
    const result = await run(origin, { MAX_REQUESTS: "1", REQUEST_TIMEOUT_MS: "50" });
    assert.equal(result.code, 1, result.output);
    assert.match(result.output, /timeout/);
  });
});

test("load runner fails HTTP-200 error envelopes and empty successful sample sets", async () => {
  await withServer((_request, response) => { json(response, { error: "fixture failure" }); }, async (origin) => {
    const result = await run(origin, { MAX_REQUESTS: "1" });
    assert.equal(result.code, 1, result.output);
    assert.match(result.output, /invalid-api-response/);
  });
});
