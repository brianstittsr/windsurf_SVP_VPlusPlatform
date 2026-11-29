/**
 * Server-side LMS operations (Firebase Admin SDK).
 *
 * All learner-record writes (enrollments, progress, quiz attempts,
 * certificates, purchases) go through these helpers so Firestore rules can
 * deny direct client writes. Never import from client components.
 */

import { Timestamp, FieldValue } from "firebase-admin/firestore";
import type { NextRequest } from "next/server";
import {
  requireAdminDb,
  requireAuthenticatedActor,
  GPTLessonAuthError,
  type AuthenticatedActor,
} from "@/lib/gpt-lesson-server";
import { LMS_COLLECTIONS } from "@/lib/firebase-lms";
import { completionPercentage, hasTrainingAccess } from "@/lib/lms-integrity";

export interface StaffOrLearner {
  actor: AuthenticatedActor;
  /** teamMembers doc id — the key used in enrollment.studentId / progress.studentId */
  learnerId: string;
  displayName: string;
  email: string;
  isStaff: boolean;
}

/**
 * Authenticate the request and resolve the caller's LMS identity.
 * Enrollments/progress are keyed on the teamMembers doc id; for auth users
 * with no teamMembers record we fall back to the Firebase UID.
 */
export async function requireLearner(request: NextRequest): Promise<StaffOrLearner> {
  const actor = await requireAuthenticatedActor(request);
  const member = actor.teamMember;
  const role = member.role;
  return {
    actor,
    learnerId: member.id || actor.firebaseUid,
    displayName:
      [member.firstName, member.lastName].filter(Boolean).join(" ").trim() ||
      member.emailPrimary ||
      "Learner",
    email: member.emailPrimary || "",
    isStaff: role === "admin",
  };
}

// ---------------------------------------------------------------------------
// Enrollment
// ---------------------------------------------------------------------------

export interface ServerEnrollment {
  status?: string;
  id: string;
  studentId: string;
  courseId: string;
  firebaseUid?: string;
  progressPercentage: number;
  completedAt: Timestamp | null;
  certificateId: string | null;
  purchaseId?: string | null;
}

export async function getEnrollmentFor(
  learnerId: string,
  courseId: string
): Promise<ServerEnrollment | null> {
  const db = requireAdminDb();
  const snap = await db
    .collection(LMS_COLLECTIONS.ENROLLMENTS)
    .where("studentId", "==", learnerId)
    .where("courseId", "==", courseId)
    .limit(1)
    .get();
  if (snap.empty) return null;
  const doc = snap.docs[0];
  return { id: doc.id, ...(doc.data() as Omit<ServerEnrollment, "id">) };
}

export async function getEnrollmentById(
  enrollmentId: string
): Promise<ServerEnrollment | null> {
  const db = requireAdminDb();
  const snap = await db.collection(LMS_COLLECTIONS.ENROLLMENTS).doc(enrollmentId).get();
  if (!snap.exists) return null;
  return { id: snap.id, ...(snap.data() as Omit<ServerEnrollment, "id">) };
}

/** Idempotent enrollment creation. Returns { enrollmentId, created }. */
export async function ensureEnrollment(
  learnerId: string,
  courseId: string,
  purchaseId?: string
): Promise<{ enrollmentId: string; created: boolean }> {
  const db = requireAdminDb();
  const existing = await getEnrollmentFor(learnerId, courseId);
  if (existing) return { enrollmentId: existing.id, created: false };

  const ref = db.collection(LMS_COLLECTIONS.ENROLLMENTS).doc();
  await ref.set({
    id: ref.id,
    studentId: learnerId,
    courseId,
    enrolledAt: Timestamp.now(),
    completedAt: null,
    progressPercentage: 0,
    lastAccessedAt: null,
    certificateIssuedAt: null,
    certificateId: null,
    purchaseId: purchaseId || null,
    status: "active",
    progressPercent: 0,
  });
  await db
    .collection(LMS_COLLECTIONS.COURSES)
    .doc(courseId)
    .update({ enrollmentCount: FieldValue.increment(1) })
    .catch((e) => console.error("[lms] enrollmentCount increment failed:", e));

  return { enrollmentId: ref.id, created: true };
}

// ---------------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------------

export async function setLessonCompleteServer(input: {
  learnerId: string;
  lessonId: string;
  courseId: string;
  enrollmentId: string;
  completed: boolean;
}): Promise<void> {
  const db = requireAdminDb();
  const [enrollment, lesson] = await Promise.all([
    getEnrollmentById(input.enrollmentId),
    db.collection(LMS_COLLECTIONS.LESSONS).doc(input.lessonId).get(),
  ]);
  if (!enrollment || !hasTrainingAccess(enrollment) || enrollment.studentId !== input.learnerId ||
      enrollment.courseId !== input.courseId || !lesson.exists || lesson.get("courseId") !== input.courseId) {
    throw new GPTLessonAuthError("Active enrollment in this lesson's course required", 403);
  }
  const snap = await db
    .collection(LMS_COLLECTIONS.LESSON_PROGRESS)
    .where("studentId", "==", input.learnerId)
    .where("lessonId", "==", input.lessonId)
    .where("enrollmentId", "==", input.enrollmentId)
    .limit(1)
    .get();

  const now = Timestamp.now();
  const moduleId = (lesson.get("moduleId") as string | undefined) ?? null;
  const status = input.completed ? "completed" : "in-progress";

  if (snap.empty) {
    const progressId = Buffer.from(JSON.stringify([input.enrollmentId, input.lessonId])).toString("base64url");
    const ref = db.collection(LMS_COLLECTIONS.LESSON_PROGRESS).doc(progressId);
    await ref.set({
      id: ref.id,
      studentId: input.learnerId,
      firebaseUid: enrollment.firebaseUid ?? null,
      lessonId: input.lessonId,
      courseId: input.courseId,
      enrollmentId: input.enrollmentId,
      moduleId,
      status,
      isCompleted: input.completed,
      startedAt: now,
      completedAt: input.completed ? now : null,
      progressSeconds: 0,
      timeSpentSeconds: 0,
      notes: null,
      updatedAt: now,
    });
    return;
  }
  await snap.docs[0].ref.update({
    isCompleted: input.completed,
    status,
    moduleId,
    completedAt: input.completed ? now : null,
    updatedAt: now,
  });
}

/**
 * Recompute an enrollment's percentage from completed lessons and issue the
 * completion certificate server-side at 100%. Returns the fresh values.
 */
export async function recalcEnrollmentProgress(input: {
  enrollmentId: string;
  courseId: string;
  learnerId: string;
  recipientName: string;
}): Promise<{ progressPercentage: number; completed: boolean; certificateId: string | null }> {
  const db = requireAdminDb();

  const lessonsSnap = await db
    .collection(LMS_COLLECTIONS.LESSONS)
    .where("courseId", "==", input.courseId)
    .get();
  const totalLessons = lessonsSnap.size;

  const completedSnap = await db
    .collection(LMS_COLLECTIONS.LESSON_PROGRESS)
    .where("enrollmentId", "==", input.enrollmentId)
    .where("isCompleted", "==", true)
    .get();

  // Completed progress docs that no longer map to a live lesson don't count.
  const progressPercentage = completionPercentage(
    lessonsSnap.docs.map((doc) => doc.id),
    completedSnap.docs.map((doc) => doc.data().lessonId as string)
  );
  const completed = totalLessons > 0 && progressPercentage >= 100;

  const enrollmentRef = db.collection(LMS_COLLECTIONS.ENROLLMENTS).doc(input.enrollmentId);
  const updates: Record<string, unknown> = {
    progressPercentage,
    // Legacy mirror fields — kept in sync until the legacy schema is retired
    progressPercent: progressPercentage,
    lastAccessedAt: FieldValue.serverTimestamp(),
  };
  if (completed) {
    updates.completedAt = Timestamp.now();
    updates.status = "completed";
  } else {
    updates.completedAt = null;
    updates.status = "active";
  }
  await enrollmentRef.update(updates);

  let certificateId: string | null = null;
  if (completed) {
    certificateId = await issueCertificateIfComplete({
      enrollmentId: input.enrollmentId,
      learnerId: input.learnerId,
      courseId: input.courseId,
      recipientName: input.recipientName,
    });
  } else {
    const snap = await enrollmentRef.get();
    certificateId = (snap.data()?.certificateId as string | null) ?? null;
  }

  return { progressPercentage, completed, certificateId };
}

/**
 * Issue the completion certificate for a finished enrollment — idempotent.
 * Mirrors lib/firebase-lms.issueCertificate but uses the Admin SDK.
 */
export async function issueCertificateIfComplete(input: {
  enrollmentId: string;
  learnerId: string;
  courseId: string;
  recipientName: string;
}): Promise<string | null> {
  const db = requireAdminDb();
  const enrollmentRef = db.collection(LMS_COLLECTIONS.ENROLLMENTS).doc(input.enrollmentId);
  const enrollmentSnap = await enrollmentRef.get();
  if (!enrollmentSnap.exists) return null;

  const enrollment = enrollmentSnap.data() as {
    completedAt?: Timestamp | null;
    certificateId?: string | null;
  };
  if (!enrollment.completedAt) return null;
  if (enrollment.certificateId) return enrollment.certificateId;

  // Single issuer: lib/lms-certificates.tryIssueCertificate issues the
  // EFVS-numbered cert, stores the PDF, and stamps certificateId back on
  // the enrollment. It is idempotent and re-verifies completion itself.
  const { tryIssueCertificate } = await import("@/lib/lms-certificates");
  const result = await tryIssueCertificate(input.enrollmentId, input.learnerId);
  return result.certificateId ?? null;
}

// ---------------------------------------------------------------------------
// Quiz scoring
// ---------------------------------------------------------------------------

export interface QuizQuestionServer {
  id: string;
  question: string;
  options: string[];
  correctAnswer: number;
  explanation?: string;
}

export interface ParsedQuiz {
  title?: string;
  passingScore: number;
  questions: QuizQuestionServer[];
  /** Per-quiz attempt cap (markdown `Max Attempts: N`); course.maxAttempts is the fallback */
  maxAttempts?: number;
  /** Serve questions in a randomized per-attempt order (`Randomize: true`) */
  randomize: boolean;
  /** Serve a random subset of N questions from the pool (`Questions: N`) */
  questionCount?: number;
}

/**
 * Parse quiz questions from a lesson's markdown textContent.
 * Format: `### Question` headers, `A) option` lines (✓/✔ marks correct),
 * `Passing Score: NN%`, `*explanation*` lines.
 */
export function parseQuizContent(textContent: string): ParsedQuiz {
  const questions: QuizQuestionServer[] = [];
  let passingScore = 70;
  let title: string | undefined;
  let maxAttempts: number | undefined;
  let randomize = false;
  let questionCount: number | undefined;
  let current: Partial<QuizQuestionServer> | null = null;
  let qNum = 0;

  const flush = () => {
    if (current?.question && current.options && current.options.length > 0) {
      questions.push(current as QuizQuestionServer);
    }
    current = null;
  };

  for (const rawLine of textContent.split("\n")) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const scoreMatch = trimmed.match(/Passing Score:\s*(\d+)%/i);
    if (scoreMatch) {
      passingScore = parseInt(scoreMatch[1], 10);
      continue;
    }

    const attemptsMatch = trimmed.match(/Max Attempts:\s*(\d+)/i);
    if (attemptsMatch) {
      maxAttempts = parseInt(attemptsMatch[1], 10);
      continue;
    }

    if (/^Randomize(?:\s+Questions)?:\s*(true|yes)/i.test(trimmed)) {
      randomize = true;
      continue;
    }

    const countMatch = trimmed.match(/^Questions:\s*(\d+)/i);
    if (countMatch) {
      questionCount = parseInt(countMatch[1], 10);
      continue;
    }

    if (!title && /^#\s+\w/.test(trimmed) && !trimmed.startsWith("##")) {
      title = trimmed.replace(/^#\s*/, "");
      continue;
    }

    const questionMatch = trimmed.match(/^###?\s*(?:Question\s*\d+|Q\d+)[.:]?\s*(.*)/i);
    if (questionMatch || trimmed.match(/^###?\s+\w/)) {
      flush();
      current = {
        id: `q${++qNum}`,
        question: questionMatch ? questionMatch[1] : trimmed.replace(/^###?\s*/, ""),
        options: [],
        correctAnswer: 0,
      };
      continue;
    }

    const optionMatch = trimmed.match(/^([A-Z])[).]\s*(.*)/i);
    if (optionMatch && current) {
      const optionText = optionMatch[2];
      const isCorrect = optionText.includes("✓") || optionText.includes("✔");
      const cleanText = optionText.replace(/[✓✔]/g, "").trim();
      if (isCorrect) current.correctAnswer = current.options?.length || 0;
      current.options = [...(current.options || []), cleanText];
      continue;
    }

    if (trimmed.startsWith("*") && current) {
      current.explanation = trimmed.replace(/^\*+|\*+$/g, "").trim();
    }
  }
  flush();

  return { title, passingScore, questions, maxAttempts, randomize, questionCount };
}

/**
 * Deterministic per-attempt question ordering: shuffles when the quiz
 * requests randomization, then truncates to questionCount if the pool
 * is larger. Same inputs → same order, so POST can re-derive the
 * served set from the client's seed.
 */
export function selectQuizQuestions(
  quiz: ParsedQuiz,
  seed?: string
): QuizQuestionServer[] {
  let questions = quiz.questions;
  if (quiz.randomize && seed) {
    // mulberry32 — small deterministic PRNG seeded from a string hash
    let h = 1779033703;
    for (let i = 0; i < seed.length; i++) {
      h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    const rand = () => {
      h = Math.imul(h ^ (h >>> 16), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      return (h ^= h >>> 16) >>> 0;
    };
    questions = [...questions];
    for (let i = questions.length - 1; i > 0; i--) {
      const j = rand() % (i + 1);
      [questions[i], questions[j]] = [questions[j], questions[i]];
    }
  }
  if (quiz.questionCount && quiz.questionCount > 0 && quiz.questionCount < questions.length) {
    questions = questions.slice(0, quiz.questionCount);
  }
  return questions;
}
