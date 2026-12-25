import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { lmsApiError, requireLmsStaff } from "@/lib/lms-api-auth";
import { COLLECTIONS } from "@/lib/schema";
import { LMS_COLLECTIONS } from "@/lib/firebase-lms";

const QUIZ_ATTEMPTS = "lms_quiz_attempts";

interface CourseStats {
  courseId: string;
  code: string;
  title: string;
  enrollments: number;
  completions: number;
  avgProgress: number;
  avgQuizScore: number | null;
  quizAttempts: number;
  certificatesIssued: number;
}

interface ActivityItem {
  kind: "enrollment" | "quiz_attempt" | "lesson_completed" | "certificate";
  at: string;
  studentName: string;
  detail: string;
}

function toIso(value: unknown): string {
  if (!value) return "";
  if (value instanceof Date) return value.toISOString();
  const v = value as { toDate?: () => Date; _seconds?: number };
  if (typeof v.toDate === "function") return v.toDate().toISOString();
  if (typeof v._seconds === "number") return new Date(v._seconds * 1000).toISOString();
  return "";
}

/**
 * GET /api/admin/reports/summary
 * Class-level analytics for staff dashboards: per-course enrollment,
 * completion, average progress, quiz performance, certificates — plus
 * a merged "current learner activity" feed. Aggregation is computed
 * server-side over bounded reads (caps noted per query).
 */
export async function GET(req: NextRequest) {
  try {
    const actor = await requireLmsStaff(req);
    if (!adminDb) return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
    const db = adminDb;

    const [coursesSnap, enrollmentsSnap, quizSnap, certsSnap, membersSnap, progressSnap, auditSnap] =
      await Promise.all([
        db.collection(COLLECTIONS.COURSES).limit(500).get(),
        db.collection(COLLECTIONS.ENROLLMENTS).limit(5000).get(),
        db.collection(QUIZ_ATTEMPTS).limit(10000).get(),
        db.collection(COLLECTIONS.CERTIFICATES).limit(5000).get(),
        db.collection(COLLECTIONS.TEAM_MEMBERS).limit(2000).get(),
        db.collection(LMS_COLLECTIONS.LESSON_PROGRESS).limit(10000).get(),
        actor.role === "admin"
          ? db.collection(COLLECTIONS.AUDIT_LOGS).orderBy("createdAt", "desc").limit(50).get()
          : Promise.resolve({ docs: [] }),
      ]);

    const memberName = new Map<string, string>();
    for (const doc of membersSnap.docs) {
      const d = doc.data();
      memberName.set(doc.id, [d.firstName, d.lastName].filter(Boolean).join(" ") || d.emailPrimary || "");
    }
    const courseTitle = new Map<string, string>();
    for (const doc of coursesSnap.docs) courseTitle.set(doc.id, doc.get("title") || "");

    const stats = new Map<string, CourseStats>();
    for (const doc of coursesSnap.docs) {
      stats.set(doc.id, {
        courseId: doc.id,
        code: doc.get("code") || "",
        title: doc.get("title") || "",
        enrollments: 0,
        completions: 0,
        avgProgress: 0,
        avgQuizScore: null,
        quizAttempts: 0,
        certificatesIssued: 0,
      });
    }

    const progressSum = new Map<string, number>();
    const progressCount = new Map<string, number>();
    const scoreSum = new Map<string, number>();
    const scoreCount = new Map<string, number>();

    for (const doc of enrollmentsSnap.docs) {
      const d = doc.data();
      const s = stats.get(d.courseId);
      if (!s) continue;
      s.enrollments += 1;
      if (d.completedAt || d.status === "completed") s.completions += 1;
      progressSum.set(d.courseId, (progressSum.get(d.courseId) || 0) + (d.progressPercentage ?? d.progressPercent ?? 0));
      progressCount.set(d.courseId, (progressCount.get(d.courseId) || 0) + 1);
    }
    for (const doc of quizSnap.docs) {
      const d = doc.data();
      const s = stats.get(d.courseId);
      if (!s) continue;
      s.quizAttempts += 1;
      if (typeof d.score === "number") {
        scoreSum.set(d.courseId, (scoreSum.get(d.courseId) || 0) + d.score);
        scoreCount.set(d.courseId, (scoreCount.get(d.courseId) || 0) + 1);
      }
    }
    for (const doc of certsSnap.docs) {
      const s = stats.get(doc.get("courseId"));
      if (s) s.certificatesIssued += 1;
    }
    for (const s of stats.values()) {
      s.avgProgress = progressCount.get(s.courseId)
        ? Math.round((progressSum.get(s.courseId) || 0) / (progressCount.get(s.courseId) || 1))
        : 0;
      s.avgQuizScore = scoreCount.get(s.courseId)
        ? Math.round((scoreSum.get(s.courseId) || 0) / (scoreCount.get(s.courseId) || 1))
        : null;
    }

    // Merged activity feed — most recent across enrollment, quiz, lesson, cert events.
    const activity: ActivityItem[] = [];
    for (const doc of enrollmentsSnap.docs) {
      const d = doc.data();
      const at = toIso(d.enrolledAt);
      if (at) activity.push({
        kind: "enrollment", at,
        studentName: memberName.get(d.studentId) || d.studentId || "",
        detail: `Enrolled in ${courseTitle.get(d.courseId) || d.courseId}`,
      });
      const completed = toIso(d.completedAt);
      if (completed) activity.push({
        kind: "certificate", at: completed,
        studentName: memberName.get(d.studentId) || d.studentId || "",
        detail: `Completed ${courseTitle.get(d.courseId) || d.courseId}`,
      });
    }
    for (const doc of quizSnap.docs) {
      const d = doc.data();
      const at = toIso(d.completedAt || d.createdAt || d.attemptedAt);
      if (at) activity.push({
        kind: "quiz_attempt", at,
        studentName: memberName.get(d.studentId) || d.studentId || "",
        detail: `Quiz attempt${d.passed === true ? " (passed)" : d.passed === false ? " (failed)" : ""} — ${d.score ?? "?"}%`,
      });
    }
    for (const doc of progressSnap.docs) {
      const d = doc.data();
      const at = toIso(d.completedAt);
      if (at && d.isCompleted === true) activity.push({
        kind: "lesson_completed", at,
        studentName: memberName.get(d.studentId) || d.studentId || "",
        detail: `Completed a lesson in ${courseTitle.get(d.courseId) || d.courseId}`,
      });
    }
    activity.sort((a, b) => b.at.localeCompare(a.at));

    const audit = auditSnap.docs.map((doc) => {
      const d = doc.data();
      return {
        id: doc.id,
        at: toIso(d.createdAt),
        actor: d.actorEmail || d.actorId || "",
        action: d.action || "",
        entity: `${d.entityType || ""}/${d.entityId || ""}`,
      };
    });

    return NextResponse.json({
      data: {
        generatedAt: new Date().toISOString(),
        totals: {
          courses: stats.size,
          enrollments: enrollmentsSnap.size,
          completions: [...stats.values()].reduce((n, s) => n + s.completions, 0),
          quizAttempts: quizSnap.size,
          certificates: certsSnap.size,
          learners: memberName.size,
        },
        courses: [...stats.values()].sort((a, b) => b.enrollments - a.enrollments),
        recentActivity: activity.slice(0, 50),
        recentAudit: audit,
      },
    });
  } catch (error) {
    return lmsApiError(error);
  }
}
