import { Timestamp } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase-admin";
import { tryIssueCertificate } from "@/lib/lms-certificates";
import { completionPercentage } from "@/lib/lms-integrity";
import { COLLECTIONS, type CourseDoc, type EnrollmentDoc } from "@/lib/schema";

export interface EnrollmentCompletionResult {
  progressPercent: number;
  completed: boolean;
}

export interface CourseCompletionMap {
  moduleIds: string[];
  /** Modules where every contained lesson is complete (or that carry a
   * module-level completion record when the module has no lessons). */
  completedModuleIds: Set<string>;
  lessonIds: string[];
  completedLessonIds: Set<string>;
}

/**
 * Compute per-module and per-lesson completion for an enrollment. Progress
 * docs may be lesson-granular (`lessonId` set — written by the lesson/quiz/AI
 * routes) or module-granular (`moduleId` only — written by
 * /api/lms/progress/complete for courses with no lessons). Both count.
 */
export async function computeCourseCompletionMap(
  courseId: string,
  enrollmentId: string
): Promise<CourseCompletionMap> {
  if (!adminDb) throw new Error("Learning records are unavailable");
  const [moduleSnap, lessonSnap, progressSnap] = await Promise.all([
    adminDb.collection(COLLECTIONS.COURSE_MODULES).where("courseId", "==", courseId).get(),
    adminDb.collection(COLLECTIONS.COURSE_LESSONS).where("courseId", "==", courseId).get(),
    adminDb.collection(COLLECTIONS.LESSON_PROGRESS).where("enrollmentId", "==", enrollmentId).get(),
  ]);

  const completedLessonIds = new Set<string>();
  const moduleLevelCompletedIds = new Set<string>();
  for (const progress of progressSnap.docs) {
    const isDone =
      progress.get("status") === "completed" || progress.get("isCompleted") === true;
    if (!isDone) continue;
    const lessonId = progress.get("lessonId") as string | undefined;
    const moduleId = progress.get("moduleId") as string | undefined;
    if (lessonId) completedLessonIds.add(lessonId);
    else if (moduleId) moduleLevelCompletedIds.add(moduleId);
  }

  const lessonsByModule = new Map<string, string[]>();
  for (const lesson of lessonSnap.docs) {
    const moduleId = lesson.get("moduleId") as string | undefined;
    if (!moduleId) continue;
    const list = lessonsByModule.get(moduleId) ?? [];
    list.push(lesson.id);
    lessonsByModule.set(moduleId, list);
  }

  const moduleIds = moduleSnap.docs.map((module) => module.id);
  const completedModuleIds = new Set<string>();
  for (const moduleId of moduleIds) {
    const moduleLessonIds = lessonsByModule.get(moduleId) ?? [];
    const complete =
      moduleLessonIds.length > 0
        ? moduleLessonIds.every((id) => completedLessonIds.has(id))
        : moduleLevelCompletedIds.has(moduleId);
    if (complete) completedModuleIds.add(moduleId);
  }

  return {
    moduleIds,
    completedModuleIds,
    lessonIds: lessonSnap.docs.map((doc) => doc.id),
    completedLessonIds,
  };
}

/** Recompute progress and completion from LMS-owned module/runtime/assessment records. */
export async function reconcileEnrollmentCompletion(enrollmentId: string): Promise<EnrollmentCompletionResult> {
  if (!adminDb) throw new Error("Learning records are unavailable");
  const enrollmentSnap = await adminDb.collection(COLLECTIONS.ENROLLMENTS).doc(enrollmentId).get();
  if (!enrollmentSnap.exists) throw new Error("Enrollment not found");
  const enrollment = { id: enrollmentSnap.id, ...enrollmentSnap.data() } as EnrollmentDoc;
  const courseSnap = await adminDb.collection(COLLECTIONS.COURSES).doc(enrollment.courseId).get();
  if (!courseSnap.exists) throw new Error("Course not found");
  const course = { ...courseSnap.data(), id: courseSnap.id } as CourseDoc;

  const [map, examBankSnap, runtimeSnap] = await Promise.all([
    computeCourseCompletionMap(course.id, enrollment.id),
    adminDb.collection(COLLECTIONS.QUESTION_BANKS).where("courseId", "==", course.id).where("type", "==", "exam").get(),
    course.format === "scorm"
      ? adminDb.collection(COLLECTIONS.SCORM_RUNTIME).where("enrollmentId", "==", enrollment.id).limit(1).get()
      : Promise.resolve(null),
  ]);

  const { moduleIds, completedModuleIds, lessonIds, completedLessonIds } = map;
  const modulesComplete = moduleIds.length > 0 && moduleIds.every((id) => completedModuleIds.has(id));
  const runtimeStatus = runtimeSnap && !runtimeSnap.empty ? String(runtimeSnap.docs[0].get("lessonStatus") || "").toLowerCase() : "";
  const scormComplete = course.format === "scorm" && ["completed", "passed"].includes(runtimeStatus);
  const moduleProgress = lessonIds.length
    ? completionPercentage(lessonIds, [...completedLessonIds])
    : moduleIds.length
      ? Math.round((moduleIds.filter((id) => completedModuleIds.has(id)).length / moduleIds.length) * 100)
      : scormComplete ? 100 : 0;

  let passedExam = examBankSnap.empty;
  if (!examBankSnap.empty) {
    const examIds = new Set(examBankSnap.docs.map((exam) => exam.id));
    const attempts = await adminDb.collection(COLLECTIONS.EXAM_ATTEMPTS)
      .where("enrollmentId", "==", enrollment.id)
      .where("passed", "==", true)
      .get();
    passedExam = attempts.docs.some((attempt) => examIds.has(String(attempt.get("quizId"))));
  }
  const hasCompletionSignal = moduleIds.length > 0 || scormComplete || !examBankSnap.empty;
  const completed = scormComplete || (hasCompletionSignal && (moduleIds.length > 0 ? modulesComplete : passedExam) && passedExam);
  const percent = completed ? 100 : moduleProgress;
  const now = Timestamp.now();
  await adminDb.collection(COLLECTIONS.ENROLLMENTS).doc(enrollment.id).update({
    progressPercent: percent,
    progressPercentage: percent,
    lastAccessedAt: now,
    ...(completed ? { status: "completed", completedAt: enrollment.completedAt || now } : {}),
    updatedAt: now,
  });
  if (completed) {
    try {
      await tryIssueCertificate(enrollment.id, enrollment.firebaseUid);
    } catch (error) {
      console.error("[completion] automatic certificate issuance failed:", error);
    }
  }
  return { progressPercent: percent, completed };
}
