import { z } from "zod";

/**
 * Request-body schemas for checkout routes. Kept dependency-free so unit
 * tests can import them without pulling in Firebase/Stripe server code.
 */
export const testCheckoutSchema = z.object({
  courseId: z.string().min(1).max(160),
  cardholderName: z.string().trim().min(2).max(120),
  cardNumber: z.string().trim().regex(/^\d{12,19}$/, "Enter a valid card number"),
  expiry: z.string().trim().regex(/^(0[1-9]|1[0-2])\/\d{2}$/, "Use MM/YY"),
  cvc: z.string().trim().regex(/^\d{3,4}$/, "Use a 3–4 digit CVC"),
});
