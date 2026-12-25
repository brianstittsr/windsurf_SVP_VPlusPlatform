import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { lmsApiError, requireLmsActor, type LmsApiActor } from "@/lib/lms-api-auth";
import { COLLECTIONS } from "@/lib/schema";
import { hasTrainingAccess } from "@/lib/lms-integrity";
import { LMS_COLLECTIONS } from "@/lib/firebase-lms";

/**
 * GET /api/lms/lessons?lessonId=.. or ?moduleId=..&courseId=..
 * Learner-scoped lesson reads — courseLessons docs are staff-only in
 * Firestore rules because quiz lessons embed answer keys in textContent.
 * Students must hold an active/completed enrollment in the lesson's
 * course. Quiz payloads (textContent/contentHtml) are stripped — the
 * quiz player fetches sanitized questions via /api/lms/quiz.
 */

interface LessonRecord {
  courseId?: string;
  contentType?: string;
  textContent?: string | null;
  contentHtml?: string | null;
  [key: string]: unknown;
}

function sanitizeLesson(id: string, raw: LessonRecord) {
  const lesson = { id, ...raw };
  if (lesson.contentType === "quiz") {
    lesson.textContent = null;
    lesson.contentHtml = null;
  }
  return lesson;
}

async function requireEnrollment(db: FirebaseFirestore.Firestore, actor: LmsApiActor, courseId: string) {
  if (actor.role !== "student") return; // staff can read everything
  const enrollment = await db.collection(COLLECTIONS.ENROLLMENTS)
    .where("studentId", "==", actor.studentId)
    .where("courseId", "==", courseId)
    .get();
  if (!enrollment.docs.some((doc) => hasTrainingAccess(doc.data()))) {
    throw Object.assign(new Error("Course enrollment required"), { status: 403 });
  }
}

export async function GET(req: NextRequest) {
  try {
    const actor = await requireLmsActor(req);
    if (!adminDb) return NextResponse.json({ error: "Course content unavailable" }, { status: 503 });
    const db = adminDb;

    const lessonId = req.nextUrl.searchParams.get("lessonId");
    const moduleId = req.nextUrl.searchParams.get("moduleId");

    if (lessonId) {
      const snap = await db.collection(LMS_COLLECTIONS.LESSONS).doc(lessonId).get();
      if (!snap.exists) return NextResponse.json({ error: "Lesson not found" }, { status: 404 });
      await requireEnrollment(db, actor, snap.get("courseId") || "");
      return NextResponse.json({ data: sanitizeLesson(snap.id, snap.data() as LessonRecord) });
    }

    if (moduleId) {
      const moduleSnap = await db.collection(LMS_COLLECTIONS.COURSE_MODULES).doc(moduleId).get();
      if (!moduleSnap.exists) return NextResponse.json({ error: "Module not found" }, { status: 404 });
      await requireEnrollment(db, actor, moduleSnap.get("courseId") || "");
      const snap = await db.collection(LMS_COLLECTIONS.LESSONS)
        .where("moduleId", "==", moduleId)
        .orderBy("sortOrder", "asc")
        .get();
      return NextResponse.json({
        data: snap.docs.map((doc) => sanitizeLesson(doc.id, doc.data() as LessonRecord)),
      });
    }

    return NextResponse.json({ error: "lessonId or moduleId is required" }, { status: 400 });
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 403) return NextResponse.json({ error: "Course enrollment required" }, { status: 403 });
    return lmsApiError(error);
  }
}
