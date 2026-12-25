import { test } from "node:test";
import assert from "node:assert/strict";
import { hasTrainingAccess, completionPercentage } from "../lib/lms-integrity.ts";

test("only active and completed enrollments grant training access", () => {
  for (const status of ["cancelled", "refunded", "pending", "expired", undefined, null]) {
    assert.equal(hasTrainingAccess({ status }), false);
  }
  assert.equal(hasTrainingAccess({ status: "active" }), true);
  assert.equal(hasTrainingAccess({ status: "completed" }), true);
});

test("completion deduplicates progress and excludes foreign lessons", () => {
  assert.equal(completionPercentage(["a", "b"], ["a", "a", "foreign"]), 50);
  assert.equal(completionPercentage([], ["a"]), 0);
  assert.equal(completionPercentage(["a", "b"], ["a", "b"]), 100);
});

test("rounding cannot complete a course with an unfinished lesson", () => {
  const lessons = Array.from({ length: 300 }, (_, index) => String(index));
  assert.equal(completionPercentage(lessons, lessons.slice(1)), 99);
});
