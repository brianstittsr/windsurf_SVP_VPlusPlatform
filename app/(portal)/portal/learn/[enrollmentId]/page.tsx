"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { getEnrollment } from "@/lib/lms";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";

/**
 * Legacy learner route — superseded by the course→module→lesson player at
 * /portal/my-courses/[courseId]. Redirects once the enrollment's courseId
 * resolves.
 */
export default function LegacyLearnRedirect() {
  const params = useParams();
  const router = useRouter();
  const enrollmentId = params.enrollmentId as string;

  useEffect(() => {
    let active = true;
    getEnrollment(enrollmentId)
      .then((enrollment) => {
        if (!active) return;
        router.replace(
          enrollment?.courseId
            ? `/portal/my-courses/${enrollment.courseId}`
            : "/portal/my-courses"
        );
      })
      .catch(() => active && router.replace("/portal/my-courses"));
    return () => {
      active = false;
    };
  }, [enrollmentId, router]);

  return (
    <div className="flex flex-col items-center justify-center min-h-[400px] gap-4">
      <Loader2 className="h-8 w-8 animate-spin text-primary" />
      <p className="text-sm text-muted-foreground">Taking you to the course…</p>
      <Button variant="ghost" size="sm" asChild>
        <Link href="/portal/my-courses">Back to My Courses</Link>
      </Button>
    </div>
  );
}
