import { NextRequest, NextResponse } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { z } from "zod";
import {
  GPTLessonAuthError,
  isStaffRole,
  requireAdminDb,
} from "@/lib/gpt-lesson-server";
import {
  getEnrollmentById,
  parseQuizContent,
  recalcEnrollmentProgress,
  requireLearner,
  selectQuizQuestions,
  setLessonCompleteServer,
  type ParsedQuiz,
} from "@/lib/lms-server";
import { LMS_COLLECTIONS, type LessonDoc } from "@/lib/firebase-lms";
import { createRateLimiter } from "@/lib/rate-limit";
import { hasTrainingAccess } from "@/lib/lms-integrity";

export const dynamic = "force-dynamic";

const QUIZ_ATTEMPTS = "lms_quiz_attempts";
// Best-effort per-IP throttle on grading writes (30/min).
const submitLimiter = createRateLimiter({ windowMs: 60_000, max: 30 });

const submitSchema = z.object({
  lessonId: z.string().min(1).max(120),
  courseId: z.string().min(1).max(120),
  enrollmentId: z.string().min(1).max(120),
  answers: z.array(z.number().int().min(0).max(25)).min(1).max(100),
  seed: z.string().min(1).max(64).optional(),
});

function handleError(error: unknown): NextResponse {
  if (error instanceof GPTLessonAuthError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error("[lms/quiz] error:", error);
  return NextResponse.json({ error: "Quiz request failed" }, { status: 500 });
}

async function loadQuizLesson(lessonId: string) {
  const db = requireAdminDb();
  const snap = await db.collection(LMS_COLLECTIONS.LESSONS).doc(lessonId).get();
  if (!snap.exists) return null;
  return { id: snap.id, ...(snap.data() as Omit<LessonDoc, "id">) };
}

/** Prior submitted attempts for this learner+lesson. */
async function countAttempts(studentId: string, lessonId: string): Promise<number> {
  const db = requireAdminDb();
  const snap = await db
    .collection(QUIZ_ATTEMPTS)
    .where("studentId", "==", studentId)
    .where("lessonId", "==", lessonId)
    .get();
  return snap.size;
}

/** Per-quiz cap wins over the course-level maxAttempts; 0 means unlimited. */
async function resolveMaxAttempts(quiz: ParsedQuiz, courseId: string): Promise<number> {
  if (quiz.maxAttempts && quiz.maxAttempts > 0) return quiz.maxAttempts;
  const db = requireAdminDb();
  const courseSnap = await db.collection(LMS_COLLECTIONS.COURSES).doc(courseId).get();
  const courseMax = (courseSnap.data()?.maxAttempts as number | undefined) ?? 0;
  return courseMax > 0 ? courseMax : 0;
}

/**
 * GET /api/lms/quiz?lessonId=&seed= — return the quiz questions WITHOUT
 * answers (correctAnswer/explanation stripped), in the order derived from
 * `seed` for randomized exams. Scoring happens server-side only.
 */
export async function GET(request: NextRequest) {
  try {
    const learner = await requireLearner(request);
    const lessonId = request.nextUrl.searchParams.get("lessonId");
    const seed = request.nextUrl.searchParams.get("seed") ?? undefined;
    let courseId = "";
    if (!lessonId) {
      return NextResponse.json({ error: "lessonId is required" }, { status: 400 });
    }

    const lesson = await loadQuizLesson(lessonId);
    if (!lesson || lesson.contentType !== "quiz" || !lesson.textContent) {
      return NextResponse.json({ error: "Quiz not found" }, { status: 404 });
    }

    courseId = lesson.courseId;
    if (!isStaffRole(learner.actor.teamMember.role)) {
      const enrollments = await requireAdminDb().collection(LMS_COLLECTIONS.ENROLLMENTS)
        .where("studentId", "==", learner.learnerId)
        .where("courseId", "==", courseId).get();
      if (!enrollments.docs.some((doc) => hasTrainingAccess(doc.data()))) {
        return NextResponse.json({ error: "Active enrollment required" }, { status: 403 });
      }
    }
    if (request.nextUrl.searchParams.get("attempts") === "true") {
      const attempts = await requireAdminDb().collection(QUIZ_ATTEMPTS)
        .where("studentId", "==", learner.learnerId)
        .where("lessonId", "==", lessonId).get();
      return NextResponse.json({ data: attempts.docs.map((doc) => ({ ...doc.data(), id: doc.id })) });
    }
    const quiz = parseQuizContent(lesson.textContent);
    const served = selectQuizQuestions(quiz, seed);
    const [maxAttempts, attemptsUsed] = await Promise.all([
      courseId ? resolveMaxAttempts(quiz, courseId) : Promise.resolve(quiz.maxAttempts ?? 0),
      countAttempts(learner.learnerId, lessonId),
    ]);

    return NextResponse.json({
      data: {
        title: quiz.title ?? lesson.title,
        passingScore: quiz.passingScore,
        randomize: quiz.randomize,
        maxAttempts: maxAttempts || null,
        attemptsUsed,
        attemptsRemaining: maxAttempts > 0 ? Math.max(0, maxAttempts - attemptsUsed) : null,
        questions: served.map((q) => ({
          id: q.id,
          question: q.question,
          options: q.options,
        })),
      },
    });
  } catch (error) {
    return handleError(error);
  }
}

/**
 * POST /api/lms/quiz — submit answers, score server-side, store the attempt,
 * and mark the lesson complete when passed. Questions/answers are never
 * trusted from the client; the served order is re-derived from `seed`.
 */
export async function POST(request: NextRequest) {
  try {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    if (submitLimiter.isLimited(ip)) {
      return NextResponse.json({ error: "Too many submissions. Please try again later." }, { status: 429 });
    }
    const learner = await requireLearner(request);
    const parsed = submitSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid quiz submission" }, { status: 400 });
    }
    const { lessonId, courseId, enrollmentId, answers, seed } = parsed.data;

    const enrollment = await getEnrollmentById(enrollmentId);
    if (!enrollment || enrollment.courseId !== courseId) {
      return NextResponse.json({ error: "Enrollment not found" }, { status: 404 });
    }
    if (enrollment.studentId !== learner.learnerId && !isStaffRole(learner.actor.teamMember.role)) {
      return NextResponse.json({ error: "Not your enrollment" }, { status: 403 });
    }

    const lesson = await loadQuizLesson(lessonId);
    if (!lesson || lesson.contentType !== "quiz" || !lesson.textContent) {
      return NextResponse.json({ error: "Quiz not found" }, { status: 404 });
    }

    if (lesson.courseId !== courseId || !hasTrainingAccess(enrollment)) {
      return NextResponse.json({ error: "Active enrollment in the quiz course required" }, { status: 403 });
    }
    const quiz = parseQuizContent(lesson.textContent);
    if (quiz.questions.length === 0) {
      return NextResponse.json({ error: "Quiz has no questions" }, { status: 422 });
    }

    const maxAttempts = await resolveMaxAttempts(quiz, courseId);
    let attemptsUsed = await countAttempts(enrollment.studentId, lessonId);
    if (maxAttempts > 0 && attemptsUsed >= maxAttempts) {
      return NextResponse.json(
        { error: `Maximum attempts reached (${maxAttempts})`, data: { maxAttempts, attemptsUsed } },
        { status: 429 }
      );
    }

    // Score against the served order, re-derived from the attempt seed.
    const served = selectQuizQuestions(quiz, seed);
    if (answers.length !== served.length) {
      return NextResponse.json({ error: "Answer count does not match the quiz" }, { status: 400 });
    }

    let correct = 0;
    served.forEach((q, i) => {
      if (answers[i] === q.correctAnswer) correct += 1;
    });
    const score = Math.round((correct / served.length) * 100);
    const passed = score >= quiz.passingScore;

    const db = requireAdminDb();
    const attemptRef = db.collection(QUIZ_ATTEMPTS).doc();
    await db.runTransaction(async (transaction) => {
      const priorAttempts = await transaction.get(db.collection(QUIZ_ATTEMPTS)
        .where("studentId", "==", enrollment.studentId)
        .where("lessonId", "==", lessonId));
      attemptsUsed = priorAttempts.size;
      if (maxAttempts > 0 && attemptsUsed >= maxAttempts) {
        throw new GPTLessonAuthError("Maximum attempts reached", 429);
      }
      transaction.set(attemptRef, {
        id: attemptRef.id,
        studentId: enrollment.studentId,
        lessonId,
        courseId,
        enrollmentId,
        attemptNumber: attemptsUsed + 1,
        seed: seed ?? null,
        servedQuestionIds: served.map((q) => q.id),
        questions: served.map((q) => ({
          id: q.id,
          question: q.question,
          options: q.options,
          correctAnswer: q.correctAnswer,
          explanation: q.explanation ?? null,
        })),
        answers,
        score,
        totalQuestions: served.length,
        passed,
        passingScore: quiz.passingScore,
        startedAt: Timestamp.now(),
        completedAt: Timestamp.now(),
      });
    });

    let certificateId: string | null = null;
    let progressPercentage = enrollment.progressPercentage;
    if (passed) {
      await setLessonCompleteServer({
        learnerId: enrollment.studentId,
        lessonId,
        courseId,
        enrollmentId,
        completed: true,
      });
      const result = await recalcEnrollmentProgress({
        enrollmentId,
        courseId,
        learnerId: enrollment.studentId,
        recipientName: learner.displayName,
      });
      progressPercentage = result.progressPercentage;
      certificateId = result.certificateId;
    }

    return NextResponse.json({
      data: {
        attemptId: attemptRef.id,
        attemptNumber: attemptsUsed + 1,
        maxAttempts: maxAttempts || null,
        attemptsRemaining: maxAttempts > 0 ? Math.max(0, maxAttempts - attemptsUsed - 1) : null,
        score,
        passed,
        passingScore: quiz.passingScore,
        correctCount: correct,
        totalQuestions: served.length,
        answers,
        questions: served.map((q) => ({
          id: q.id,
          question: q.question,
          options: q.options,
          correctAnswer: q.correctAnswer,
          explanation: q.explanation ?? null,
        })),
        progressPercentage,
        certificateId,
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
