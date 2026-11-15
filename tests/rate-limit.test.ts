import { test } from "node:test";
import assert from "node:assert/strict";
import { createRateLimiter } from "../lib/rate-limit.ts";

test("allows up to max requests within the window", () => {
  const limiter = createRateLimiter({ windowMs: 60_000, max: 3 });
  assert.equal(limiter.isLimited("ip1", 1_000), false);
  assert.equal(limiter.isLimited("ip1", 2_000), false);
  assert.equal(limiter.isLimited("ip1", 3_000), false);
});

test("blocks the request that exceeds max", () => {
  const limiter = createRateLimiter({ windowMs: 60_000, max: 3 });
  limiter.isLimited("ip1", 1_000);
  limiter.isLimited("ip1", 2_000);
  limiter.isLimited("ip1", 3_000);
  assert.equal(limiter.isLimited("ip1", 4_000), true);
});

test("window slides: old hits expire and requests pass again", () => {
  const limiter = createRateLimiter({ windowMs: 10_000, max: 2 });
  limiter.isLimited("ip1", 0);
  limiter.isLimited("ip1", 5_000);
  assert.equal(limiter.isLimited("ip1", 6_000), true);
  // t=0 hit expired at t=11_000 -> one slot free
  assert.equal(limiter.isLimited("ip1", 11_000), false);
});

test("limits are independent per key", () => {
  const limiter = createRateLimiter({ windowMs: 60_000, max: 1 });
  assert.equal(limiter.isLimited("ip1", 0), false);
  assert.equal(limiter.isLimited("ip2", 0), false);
  assert.equal(limiter.isLimited("ip1", 1), true);
});
