import { NextRequest, NextResponse } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { testCheckoutSchema } from "@/lib/checkout-schemas";
import {
  COLLECTIONS,
  type CourseDoc,
  type EnrollmentDoc,
  type InvoiceDoc,
  type OrderDoc,
  type PaymentDoc,
  type TeamMemberDoc,
} from "@/lib/schema";

/**
 * Development-only checkout simulator. Fulfills a course order exactly like
 * the Stripe webhook does, without contacting Stripe. Card fields are
 * validated for shape only — no card data is logged or persisted.
 *
 * Guardrails: requires ENABLE_TEST_CHECKOUT=true AND a non-production
 * NODE_ENV. The route returns 404 otherwise so its existence is not exposed.
 */
function isTestCheckoutEnabled(): boolean {
  return process.env.ENABLE_TEST_CHECKOUT === "true" && process.env.NODE_ENV !== "production";
}

export async function POST(req: NextRequest) {
  if (!isTestCheckoutEnabled()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!adminDb || !adminAuth) {
    return NextResponse.json({ error: "Payments are not configured" }, { status: 503 });
  }
  const authorization = req.headers.get("authorization") || "";
  const idToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!idToken) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(idToken);
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = testCheckoutSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid test checkout request" }, { status: 400 });
  }
  const { courseId } = parsed.data;
  try {
    const memberSnapshot = await adminDb.collection(COLLECTIONS.TEAM_MEMBERS)
      .where("firebaseUid", "==", decoded.uid)
      .limit(1)
      .get();
    if (memberSnapshot.empty) return NextResponse.json({ error: "Student profile is not ready" }, { status: 403 });
    const member = { id: memberSnapshot.docs[0].id, ...memberSnapshot.docs[0].data() } as TeamMemberDoc;

    const courseSnap = await adminDb.collection(COLLECTIONS.COURSES).doc(courseId).get();
    if (!courseSnap.exists) return NextResponse.json({ error: "Course not found" }, { status: 404 });
    const course = { ...courseSnap.data(), id: courseSnap.id } as CourseDoc;
    if (course.published !== true || course.archived === true) {
      return NextResponse.json({ error: "This course is not available for enrollment" }, { status: 409 });
    }
    if (course.purchaseMode === "registration") {
      return NextResponse.json({ error: "This program requires a staff-reviewed registration" }, { status: 409 });
    }
    if (!Number.isInteger(course.priceCents) || course.priceCents <= 0) {
      return NextResponse.json({ error: "This course has free enrollment — use the enroll option instead" }, { status: 409 });
    }
    const alreadyEnrolled = await adminDb.collection(COLLECTIONS.ENROLLMENTS)
      .where("firebaseUid", "==", decoded.uid)
      .where("courseId", "==", courseId)
      .where("status", "in", ["active", "completed"])
      .limit(1)
      .get();
    if (!alreadyEnrolled.empty) {
      return NextResponse.json({ error: "You are already enrolled in this course" }, { status: 409 });
    }

    const now = Timestamp.now();
    const orderRef = adminDb.collection(COLLECTIONS.ORDERS).doc();
    const orderId = orderRef.id;
    const invoiceRef = adminDb.collection(COLLECTIONS.INVOICES).doc(`order_${orderId}`);
    const paymentRef = adminDb.collection(COLLECTIONS.PAYMENTS).doc(`test_${orderId}`);
    const enrollmentRef = adminDb.collection(COLLECTIONS.ENROLLMENTS).doc(`order_${orderId}_${courseId}`);

    const order: Omit<OrderDoc, "id"> = {
      firebaseUid: decoded.uid,
      studentId: member.id,
      courseId,
      purchaseKind: "course",
      items: [{
        courseId,
        code: course.code,
        title: course.title,
        unitAmountCents: course.priceCents,
        quantity: 1,
        includedCourseIds: course.includedCourseIds,
      }],
      subtotalCents: course.priceCents,
      discountCents: 0,
      taxCents: 0,
      totalCents: course.priceCents,
      currency: course.currency || "usd",
      status: "paid",
      fulfillmentStatus: "fulfilled",
      paymentMethod: "manual",
      stripeCheckoutSessionId: `test_session_${orderId}`,
      stripePaymentIntentId: `test_pi_${orderId}`,
      paidAt: now as unknown as OrderDoc["paidAt"],
      createdAt: now as unknown as OrderDoc["createdAt"],
    };
    const invoice: Omit<InvoiceDoc, "id"> = {
      studentId: member.id,
      firebaseUid: decoded.uid,
      courseId,
      courseIds: [courseId],
      orderId,
      amountCents: course.priceCents,
      discountCents: 0,
      netCents: course.priceCents,
      currency: course.currency || "usd",
      status: "paid",
      method: "ach-manual",
      stripeSessionId: `test_session_${orderId}`,
      stripePaymentIntentId: `test_pi_${orderId}`,
      createdAt: now as unknown as InvoiceDoc["createdAt"],
      paidAt: now as unknown as InvoiceDoc["paidAt"],
    };
    const payment: Omit<PaymentDoc, "id"> = {
      invoiceId: invoiceRef.id,
      orderId,
      studentId: member.id,
      firebaseUid: decoded.uid,
      amountCents: course.priceCents,
      method: "card",
      stripePaymentIntentId: `test_pi_${orderId}`,
      status: "succeeded",
      createdAt: now as unknown as PaymentDoc["createdAt"],
    };
    const enrollment: Omit<EnrollmentDoc, "id"> = {
      studentId: member.id,
      firebaseUid: decoded.uid,
      courseId,
      status: "active",
      progressPercent: 0,
      progressPercentage: 0,
      completedAt: null,
      lastAccessedAt: null,
      certificateIssuedAt: null,
      certificateId: null,
      enrolledAt: now as unknown as EnrollmentDoc["enrolledAt"],
      paymentId: orderId,
      orderId,
      updatedAt: now as unknown as EnrollmentDoc["updatedAt"],
    };

    const batch = adminDb.batch();
    batch.set(orderRef, order);
    batch.set(invoiceRef, invoice);
    batch.set(paymentRef, payment);
    batch.set(enrollmentRef, enrollment);
    batch.set(adminDb.collection(COLLECTIONS.AUDIT_LOGS).doc(`test_order_${orderId}`), {
      actorId: decoded.uid,
      actorEmail: decoded.email || "",
      action: "dev.test_checkout_fulfilled",
      entityType: "order",
      entityId: orderId,
      metadata: { courseId, amountCents: course.priceCents },
      createdAt: now,
    });
    await batch.commit();

    return NextResponse.json({ data: { orderId, enrollmentId: enrollmentRef.id } }, { status: 200 });
  } catch (error) {
    console.error("[dev/test-checkout] fulfillment failed:", error);
    return NextResponse.json({ error: "Test checkout failed" }, { status: 500 });
  }
}
