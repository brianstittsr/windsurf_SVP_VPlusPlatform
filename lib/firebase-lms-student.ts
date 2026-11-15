/**
 * Firebase LMS Student Utilities
 * 
 * Provides student-facing operations for course progress, quiz attempts, and certificates.
 */

import {
  collection,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  Timestamp,
} from "firebase/firestore";
import { auth, db } from "./firebase";
import type { LessonDoc } from "./firebase-lms";

const LMS_COLLECTIONS = {
  LESSONS: "lms_lessons",
  LESSON_PROGRESS: "lms_lesson_progress",
  QUIZ_ATTEMPTS: "lms_quiz_attempts",
  ENROLLMENTS: "lms_enrollments",
  CERTIFICATES: "lms_certificates",
};

// ============================================================================
// TYPES
// ============================================================================

export interface LessonProgressDoc {
  id: string;
  studentId: string;
  lessonId: string;
  courseId: string;
  enrollmentId: string;
  startedAt: Timestamp;
  completedAt: Timestamp | null;
  progressSeconds: number;
  isCompleted: boolean;
  notes: string | null;
}

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctAnswer: number;
  explanation?: string;
}

export interface QuizAttemptDoc {
  id: string;
  studentId: string;
  lessonId: string;
  courseId: string;
  enrollmentId: string;
  questions: QuizQuestion[];
  answers: number[];
  score: number;
  totalQuestions: number;
  passed: boolean;
  passingScore: number;
  startedAt: Timestamp;
  completedAt: Timestamp;
}

/** Result returned by the server-side progress/quiz APIs. */
export interface ProgressResult {
  lessonId?: string;
  isCompleted?: boolean;
  progressPercentage: number;
  courseCompleted?: boolean;
  certificateId: string | null;
}

export interface QuizSubmitResult {
  attemptId: string;
  attemptNumber: number;
  maxAttempts: number | null;
  attemptsRemaining: number | null;
  score: number;
  passed: boolean;
  passingScore: number;
  correctCount: number;
  totalQuestions: number;
  progressPercentage: number;
  certificateId: string | null;
  questions: QuizQuestion[];
}

async function authedJson<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await auth?.currentUser?.getIdToken();
  const res = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers as Record<string, string> | undefined),
    },
  });
  const json = (await res.json().catch(() => ({}))) as { data?: T; error?: string };
  if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
  return json.data as T;
}

// ============================================================================
// LESSONS (API-proxied — courseLessons docs are staff-only in rules because
// quiz lessons embed answer keys; the server strips quiz payloads for learners)
// ============================================================================

/** Fetch a single lesson via the authenticated, enrollment-checked API. */
export async function getLesson(lessonId: string): Promise<LessonDoc | null> {
  return authedJson<LessonDoc | null>(`/api/lms/lessons?lessonId=${encodeURIComponent(lessonId)}`);
}

/** Fetch a module's lessons via the authenticated, enrollment-checked API. */
export async function getLessons(moduleId: string): Promise<LessonDoc[]> {
  return authedJson<LessonDoc[]>(`/api/lms/lessons?moduleId=${encodeURIComponent(moduleId)}`);
}

// ============================================================================
// LESSON PROGRESS
// ============================================================================

export async function getLessonProgress(
  userId: string,
  lessonId: string
): Promise<LessonProgressDoc | null> {
  if (!db) throw new Error("Firebase not initialized");

  const progressRef = collection(db, LMS_COLLECTIONS.LESSON_PROGRESS);
  const q = query(
    progressRef,
    where("studentId", "==", userId),
    where("lessonId", "==", lessonId),
    limit(1)
  );
  const snapshot = await getDocs(q);

  if (snapshot.empty) return null;
  return { ...snapshot.docs[0].data(), id: snapshot.docs[0].id } as LessonProgressDoc;
}

export async function getCourseProgress(
  userId: string,
  courseId: string
): Promise<LessonProgressDoc[]> {
  if (!db) throw new Error("Firebase not initialized");

  const progressRef = collection(db, LMS_COLLECTIONS.LESSON_PROGRESS);
  const q = query(
    progressRef,
    where("studentId", "==", userId),
    where("courseId", "==", courseId)
  );
  const snapshot = await getDocs(q);

  return snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }) as LessonProgressDoc);
}

/**
 * Mark a lesson complete via the server API. The server verifies enrollment
 * ownership, writes progress, recomputes the course percentage, and issues
 * the completion certificate at 100%.
 */
export async function markLessonComplete(data: {
  userId: string;
  lessonId: string;
  courseId: string;
  enrollmentId: string;
}): Promise<ProgressResult> {
  return authedJson<ProgressResult>("/api/lms/progress", {
    method: "POST",
    body: JSON.stringify({
      lessonId: data.lessonId,
      courseId: data.courseId,
      enrollmentId: data.enrollmentId,
      completed: true,
    }),
  });
}

export async function markLessonIncomplete(data: {
  userId: string;
  lessonId: string;
  enrollmentId: string;
  courseId: string;
}): Promise<ProgressResult> {
  return authedJson<ProgressResult>("/api/lms/progress", {
    method: "POST",
    body: JSON.stringify({
      lessonId: data.lessonId,
      courseId: data.courseId,
      enrollmentId: data.enrollmentId,
      completed: false,
    }),
  });
}

// ============================================================================
// QUIZ ATTEMPTS
// ============================================================================

/** Fetch quiz questions for display — answers are stripped server-side.
 *  `seed` pins the served order for randomized exams; reuse it on submit. */
export async function getQuizForLesson(
  lessonId: string,
  options?: { courseId?: string; seed?: string }
): Promise<{
  title: string;
  passingScore: number;
  randomize?: boolean;
  maxAttempts?: number | null;
  attemptsUsed?: number;
  attemptsRemaining?: number | null;
  questions: { id: string; question: string; options: string[] }[];
}> {
  const params = new URLSearchParams({ lessonId });
  if (options?.courseId) params.set("courseId", options.courseId);
  if (options?.seed) params.set("seed", options.seed);
  return authedJson(`/api/lms/quiz?${params.toString()}`);
}

/**
 * Submit quiz answers for server-side scoring. The server parses the
 * authoritative questions from the lesson doc — the client sends only
 * answer indexes plus the `seed` used when the questions were served.
 */
export async function submitQuizAttempt(data: {
  userId: string;
  lessonId: string;
  courseId: string;
  enrollmentId: string;
  answers: number[];
  seed?: string;
}): Promise<QuizSubmitResult> {
  return authedJson<QuizSubmitResult>("/api/lms/quiz", {
    method: "POST",
    body: JSON.stringify({
      lessonId: data.lessonId,
      courseId: data.courseId,
      enrollmentId: data.enrollmentId,
      answers: data.answers,
      seed: data.seed,
    }),
  });
}

export async function getQuizAttempts(
  userId: string,
  lessonId: string
): Promise<QuizAttemptDoc[]> {
  if (!db) throw new Error("Firebase not initialized");

  const attemptsRef = collection(db, LMS_COLLECTIONS.QUIZ_ATTEMPTS);
  const q = query(
    attemptsRef,
    where("studentId", "==", userId),
    where("lessonId", "==", lessonId),
    orderBy("completedAt", "desc")
  );
  const snapshot = await getDocs(q);

  return snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }) as QuizAttemptDoc);
}

export async function getBestQuizAttempt(
  userId: string,
  lessonId: string
): Promise<QuizAttemptDoc | null> {
  if (!db) throw new Error("Firebase not initialized");

  const attempts = await getQuizAttempts(userId, lessonId);
  if (attempts.length === 0) return null;

  // Return the attempt with the highest score
  return attempts.reduce((best, current) => 
    current.score > best.score ? current : best
  );
}

// ============================================================================
// CERTIFICATES
// ============================================================================

/**
 * Idempotently ensure a completion certificate exists for a finished course.
 * Delegates to the server, which verifies the enrollment's completedAt.
 */
export async function ensureCourseCertificate(data: {
  enrollmentId: string;
  userId: string;
  courseId: string;
  courseTitle: string;
  recipientName: string;
}): Promise<string | null> {
  const result = await authedJson<{ certificateId: string | null }>(
    "/api/lms/certificate",
    {
      method: "POST",
      body: JSON.stringify({ courseId: data.courseId }),
    }
  );
  return result.certificateId;
}
