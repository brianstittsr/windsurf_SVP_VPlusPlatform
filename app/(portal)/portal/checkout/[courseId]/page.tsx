"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { auth } from "@/lib/firebase";
import { useRequireAuth } from "@/lib/hooks/use-auth";
import { getCourse, getEnrollmentForCourse } from "@/lib/lms";
import type { CourseDoc } from "@/lib/schema";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { ArrowLeft, CreditCard, FlaskConical, Loader2, ShieldCheck, ShoppingCart } from "lucide-react";

const TEST_CHECKOUT_ENABLED = process.env.NEXT_PUBLIC_ENABLE_TEST_CHECKOUT === "true";

export default function CourseCheckoutPage() {
  const params = useParams<{ courseId: string }>();
  const router = useRouter();
  const { isLoading: authLoading, isAuthenticated, profile } = useRequireAuth();
  const [course, setCourse] = useState<CourseDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [promoCode, setPromoCode] = useState("");
  const [checkingOut, setCheckingOut] = useState(false);
  const [error, setError] = useState("");
  const [testCardName, setTestCardName] = useState("Test Student");
  const [testCardNumber, setTestCardNumber] = useState("4242424242424242");
  const [testCardExpiry, setTestCardExpiry] = useState("12/34");
  const [testCardCvc, setTestCardCvc] = useState("123");

  useEffect(() => {
    if (!isAuthenticated || !params.courseId) return;
    const load = async () => {
      const c = await getCourse(params.courseId);
      setCourse(c);
      // Already enrolled → skip checkout and go straight to training.
      if (c && profile.id) {
        const enrollment = await getEnrollmentForCourse(
          profile.id,
          c.id,
          profile.firebaseUid
        );
        if (enrollment) {
          router.replace(`/portal/learn/${enrollment.id}`);
          return;
        }
      }
      setLoading(false);
    };
    void load();
  }, [isAuthenticated, params.courseId, profile.id, profile.firebaseUid, router]);

  const payWithStripe = async () => {
    if (!course || !auth?.currentUser) return;
    setCheckingOut(true);
    setError("");
    try {
      const idToken = await auth.currentUser.getIdToken();
      const response = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          courseId: course.id,
          promoCode: promoCode.trim() || undefined,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.data?.url) {
        throw new Error(result.error || "Unable to start secure checkout");
      }
      window.location.assign(result.data.url);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Unable to start checkout"
      );
      setCheckingOut(false);
    }
  };

  const payWithTestCard = async () => {
    if (!course || !auth?.currentUser) return;
    setCheckingOut(true);
    setError("");
    try {
      const idToken = await auth.currentUser.getIdToken();
      const response = await fetch("/api/dev/test-checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          courseId: course.id,
          cardholderName: testCardName.trim(),
          cardNumber: testCardNumber.replace(/[\s-]/g, ""),
          expiry: testCardExpiry.trim(),
          cvc: testCardCvc.trim(),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Test checkout failed");
      router.push(`/portal/learn/${result.data.enrollmentId}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Test checkout failed");
      setCheckingOut(false);
    }
  };

  const enrollFree = async () => {
    if (!course || !auth?.currentUser) return;
    setCheckingOut(true);
    setError("");
    try {
      const idToken = await auth.currentUser.getIdToken();
      const response = await fetch("/api/lms/enroll", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ courseId: course.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to enroll");
      router.push(`/portal/learn/${result.data.enrollmentId}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to enroll");
      setCheckingOut(false);
    }
  };

  if (authLoading || loading) {
    return <Skeleton className="h-96 w-full" />;
  }

  if (!course || course.archived) {
    return (
      <div className="py-16 text-center">
        <p className="text-muted-foreground">Course not found.</p>
        <Button variant="link" asChild className="mt-2">
          <Link href="/portal/courses">Back to catalog</Link>
        </Button>
      </div>
    );
  }

  const isFree = course.priceCents === 0;
  const discount =
    course.compareAtPriceCents != null &&
    course.compareAtPriceCents > course.priceCents
      ? course.compareAtPriceCents - course.priceCents
      : 0;

  return (
    <div className="mx-auto max-w-3xl space-y-6 py-4">
      <Button variant="ghost" asChild className="-ml-2">
        <Link href={`/portal/courses/${course.id}`}>
          <ArrowLeft className="mr-2 h-4 w-4" /> Back to course
        </Link>
      </Button>

      <div>
        <h1 className="flex items-center gap-2 text-3xl font-bold font-display">
          <ShoppingCart className="h-7 w-7 text-[#1478ac]" /> Checkout
        </h1>
        <p className="mt-1 text-muted-foreground">
          Review your order, then continue to secure Stripe checkout.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-[1fr_320px]">
        {/* Order summary */}
        <Card>
          <CardHeader>
            <CardTitle className="font-display">Order summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-4">
              {course.imageUrl && (
                <div className="relative h-20 w-32 shrink-0 overflow-hidden rounded-md">
                  <Image
                    src={course.imageUrl}
                    alt={course.title}
                    fill
                    sizes="128px"
                    className="object-cover"
                  />
                </div>
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary">{course.code}</Badge>
                  {course.category && (
                    <Badge variant="outline">{course.category}</Badge>
                  )}
                </div>
                <p className="mt-1 font-medium">{course.title}</p>
                {course.estimatedHours ? (
                  <p className="text-sm text-muted-foreground">
                    {course.estimatedHours} instructional hours
                  </p>
                ) : null}
              </div>
            </div>
            <Separator />
            <div className="space-y-1 text-sm">
              <div className="flex justify-between">
                <span>Course price</span>
                <span>
                  {isFree
                    ? "Free"
                    : `$${((course.compareAtPriceCents ?? course.priceCents) / 100).toFixed(2)}`}
                </span>
              </div>
              {discount > 0 && (
                <div className="flex justify-between text-green-700">
                  <span>Discount</span>
                  <span>-${(discount / 100).toFixed(2)}</span>
                </div>
              )}
              <Separator className="my-2" />
              <div className="flex justify-between text-base font-semibold">
                <span>Total due today</span>
                <span>
                  {isFree ? "Free" : `$${(course.priceCents / 100).toFixed(2)}`}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Payment panel */}
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="font-display">Payment</CardTitle>
            <CardDescription>
              Signed in as {profile.email || "student"}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            {isFree ? (
              <>
                <Button
                  className="w-full bg-[#1478ac] hover:bg-[#318dc1]"
                  onClick={enrollFree}
                  disabled={checkingOut}
                >
                  {checkingOut && (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  )}
                  Enroll Free &amp; Start
                </Button>
                <p className="text-xs text-muted-foreground">
                  No payment required. Enrollment starts immediately.
                </p>
              </>
            ) : (
              <>
                <div className="space-y-2">
                  <Label htmlFor="promo" className="text-xs">
                    Discount code (optional)
                  </Label>
                  <Input
                    id="promo"
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value)}
                    placeholder="Enter a veteran or promotional code"
                    autoComplete="off"
                  />
                </div>
                <Button
                  className="w-full bg-[#1478ac] hover:bg-[#318dc1]"
                  onClick={payWithStripe}
                  disabled={checkingOut}
                >
                  {checkingOut ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="mr-2 h-4 w-4" />
                  )}
                  Continue to Stripe Checkout
                </Button>
                <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  You will enter payment details on Stripe&apos;s secure page.
                  Card and bank details are never stored by EFVS.
                </p>
                {TEST_CHECKOUT_ENABLED && (
                  <div className="space-y-3 rounded-md border border-amber-300 bg-amber-50 p-3">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                      <FlaskConical className="h-3.5 w-3.5" /> Test payment (development only)
                    </p>
                    <div className="space-y-2">
                      <Input
                        value={testCardName}
                        onChange={(e) => setTestCardName(e.target.value)}
                        placeholder="Name on card"
                        aria-label="Name on card"
                      />
                      <div className="relative">
                        <CreditCard className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                          className="pl-8"
                          value={testCardNumber}
                          onChange={(e) => setTestCardNumber(e.target.value)}
                          placeholder="4242 4242 4242 4242"
                          inputMode="numeric"
                          aria-label="Test card number"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <Input
                          value={testCardExpiry}
                          onChange={(e) => setTestCardExpiry(e.target.value)}
                          placeholder="MM/YY"
                          aria-label="Expiry"
                        />
                        <Input
                          value={testCardCvc}
                          onChange={(e) => setTestCardCvc(e.target.value)}
                          placeholder="CVC"
                          inputMode="numeric"
                          aria-label="CVC"
                        />
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      className="w-full border-amber-400 text-amber-900 hover:bg-amber-100"
                      onClick={payWithTestCard}
                      disabled={checkingOut}
                    >
                      {checkingOut && (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      )}
                      Pay with test card
                    </Button>
                    <p className="text-[11px] leading-snug text-amber-800">
                      Simulates a successful payment and enrolls you immediately —
                      no Stripe keys needed. Disabled in production. Card details
                      are not stored.
                    </p>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
