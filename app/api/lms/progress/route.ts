import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { GPTLessonAuthError, isStaffRole, requireAdminDb } from "@/lib/gpt-lesson-server";
import { LMS_COLLECTIONS } from "@/lib/firebase-lms";
import { hasTrainingAccess } from "@/lib/lms-integrity";
import {
  getEnrollmentById,
  recalcEnrollmentProgress,
  requireLearner,
  setLessonCompleteServer,
} from "@/lib/lms-server";
import { serializeFirestoreData } from "@/lib/firestore-serde";

export const dynamic = "force-dynamic";

const progressSchema = z.object({
  lessonId: z.string().min(1).max(120),
  courseId: z.string().min(1).max(120),
  enrollmentId: z.string().min(1).max(120),
  completed: z.boolean().default(true),
});

function handleError(error: unknown): NextResponse {
  if (error instanceof GPTLessonAuthError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error("[lms/progress] error:", error);
  return NextResponse.json({ error: "Progress update failed" }, { status: 500 });
}

/**
 * GET /api/lms/progress?courseId=&lessonId=&studentId= — returns the caller's
 * lesson-progress docs from the `lessonProgress` collection. Staff may pass a
 * studentId (teamMembers doc id) to view another learner's progress.
 */
export async function GET(request: NextRequest) {
  try {
    const learner = await requireLearner(request);
    const url = new URL(request.url);
    const courseId = url.searchParams.get("courseId");
    const lessonId = url.searchParams.get("lessonId");
    const studentIdParam = url.searchParams.get("studentId");
    const target = learner.isStaff && studentIdParam ? studentIdParam : learner.learnerId;

    const db = requireAdminDb();
    // Single-field query only — no composite index exists on
    // (studentId, courseId) / (studentId, lessonId); filter in memory.
    const snap = await db
      .collection(LMS_COLLECTIONS.LESSON_PROGRESS)
      .where("studentId", "==", target)
      .get();
    const rows = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as Record<string, unknown>)
      .filter(
        (r) =>
          (!courseId || r.courseId === courseId) &&
          (!lessonId || r.lessonId === lessonId)
      );
    return NextResponse.json({
      data: rows.map((r) => serializeFirestoreData(r)),
    });
  } catch (error) {
    return handleError(error);
  }
}

/**
 * POST /api/lms/progress — mark a lesson complete/incomplete and recompute
 * the enrollment. Issues the certificate server-side at 100% and returns it.
 */
export async function POST(request: NextRequest) {
  try {
    const learner = await requireLearner(request);
    const parsed = progressSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid progress payload" }, { status: 400 });
    }
    const { lessonId, courseId, enrollmentId, completed } = parsed.data;

    const enrollment = await getEnrollmentById(enrollmentId);
    if (!enrollment || enrollment.courseId !== courseId) {
      return NextResponse.json({ error: "Enrollment not found" }, { status: 404 });
    }
    const owns = enrollment.studentId === learner.learnerId;
    if (!owns && !isStaffRole(learner.actor.teamMember.role)) {
      return NextResponse.json({ error: "Not your enrollment" }, { status: 403 });
    }

    if (!hasTrainingAccess(enrollment)) {
      return NextResponse.json({ error: "Active enrollment required" }, { status: 403 });
    }
    const lesson = await requireAdminDb().collection(LMS_COLLECTIONS.LESSONS).doc(lessonId).get();
    if (!lesson.exists || lesson.get("courseId") !== courseId) {
      return NextResponse.json({ error: "Lesson not found in this course" }, { status: 404 });
    }
    if (completed && ["quiz", "gptLesson", "studentInterview", "scorm"].includes(lesson.get("contentType"))) {
      return NextResponse.json({ error: "Complete this lesson through its required assessment or runtime" }, { status: 403 });
    }

    await setLessonCompleteServer({
      learnerId: enrollment.studentId,
      lessonId,
      courseId,
      enrollmentId,
      completed,
    });

    const result = await recalcEnrollmentProgress({
      enrollmentId,
      courseId,
      learnerId: enrollment.studentId,
      recipientName: learner.displayName,
    });

    return NextResponse.json({
      data: {
        lessonId,
        isCompleted: completed,
        progressPercentage: result.progressPercentage,
        courseCompleted: result.completed,
        certificateId: result.certificateId,
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
