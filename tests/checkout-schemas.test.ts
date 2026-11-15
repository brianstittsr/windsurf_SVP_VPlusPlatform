import { test } from "node:test";
import assert from "node:assert/strict";
import { testCheckoutSchema } from "../lib/checkout-schemas.ts";

const VALID = {
  courseId: "course-123",
  cardholderName: "Test Student",
  cardNumber: "4242424242424242",
  expiry: "12/34",
  cvc: "123",
};

test("accepts a valid test-checkout payload", () => {
  const parsed = testCheckoutSchema.safeParse(VALID);
  assert.equal(parsed.success, true);
});

test("rejects missing courseId", () => {
  const parsed = testCheckoutSchema.safeParse({ ...VALID, courseId: "" });
  assert.equal(parsed.success, false);
});

test("rejects malformed expiry (must be MM/YY)", () => {
  for (const expiry of ["13/34", "00/34", "1/34", "12-34", "1234", "12/345"]) {
    assert.equal(testCheckoutSchema.safeParse({ ...VALID, expiry }).success, false, `expiry ${expiry} should fail`);
  }
});

test("rejects non-numeric or wrong-length card numbers", () => {
  for (const cardNumber of ["4242abcd42424242", "123", "4111 1111 1111 1111", "4111-1111-1111-1111"]) {
    assert.equal(testCheckoutSchema.safeParse({ ...VALID, cardNumber }).success, false, `card ${cardNumber} should fail`);
  }
});

test("rejects bad CVC", () => {
  for (const cvc of ["12", "12345", "abc"]) {
    assert.equal(testCheckoutSchema.safeParse({ ...VALID, cvc }).success, false, `cvc ${cvc} should fail`);
  }
});

test("rejects short cardholder names", () => {
  assert.equal(testCheckoutSchema.safeParse({ ...VALID, cardholderName: "A" }).success, false);
});
