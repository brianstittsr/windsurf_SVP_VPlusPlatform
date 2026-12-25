/**
 * Import the EFVS AC1 RC4 SCORM package as a native Academy course using the
 * current course -> courseModules -> courseLessons data model.
 *
 * Source: docs/EFVS_AC1_SCORM_1_2_RC4_Corrected/course_data.js
 *   - course: { title, planned_duration_minutes, assessment_model, ... }
 *   - modules[]: { id, title, minutes, markdown }
 *   - questions[]: { id, module, question, choices, answer_index, explanation, source }
 *
 * Creates:
 *   - 1 native course (code AC1RC4), published
 *   - 12 courseModules, each with a cleaned text lesson + knowledge-check quiz
 *   - 1 "Practice Exams & Final Exam" module: Practice Exam A, Practice Exam B
 *     (disjoint stratified pools), and a 60-question randomized final
 *
 * Quizzes are embedded in lesson.textContent using the markdown grammar parsed
 * by lib/lms-server.ts parseQuizContent:
 *   # Title / Passing Score: 80% / Randomize: true / Questions: N /
 *   Max Attempts: N / ### Question n. ... / A) option (✓ = correct) / *expl.*
 *
 * Lesson markdown is production storyboard text; instructor-facing lines are
 * stripped (instructor opening, production/delivery/runtime direction).
 *
 * Re-running replaces the previous AC1RC4 course and its content.
 *
 * Usage: node scripts/import-ac1-rc4-native.mjs [--publish]
 *   --publish  mark the course published immediately (default: unpublished,
 *              pending SME review per RC4_README)
 */

import { readFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const PACKAGE_DIR = join(
  ROOT,
  "docs",
  "EFVS_AC1_SCORM_1_2_RC4_Corrected"
);
const COURSE_CODE = "AC1RC4";
const PUBLISH = process.argv.includes("--publish");
const QUIZ_PER_ATTEMPT = 10;
const EXAM_PER_ATTEMPT = 60;
const PASSING_SCORE = 80;

// --- env --------------------------------------------------------------------
const envPath = resolve(ROOT, ".env.local");
for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) continue;
  const eq = trimmed.indexOf("=");
  if (eq === -1) continue;
  const key = trimmed.slice(0, eq).trim();
  let value = trimmed.slice(eq + 1).trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  if (!(key in process.env)) process.env[key] = value;
}

const pick = (...names) => names.map((n) => process.env[n]).find(Boolean);
const projectId = pick("FIREBASE_PROJECT_ID", "FIREBASE_ADMIN_PROJECT_ID");
const clientEmail = pick("FIREBASE_CLIENT_EMAIL", "FIREBASE_ADMIN_CLIENT_EMAIL");
const privateKey = pick("FIREBASE_PRIVATE_KEY", "FIREBASE_ADMIN_PRIVATE_KEY")
  ?.replace(/\\\\n/g, "\n")
  .replace(/\\n/g, "\n");

if (getApps().length === 0) {
  if (projectId && clientEmail && privateKey) {
    initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
  } else {
    console.error("Missing Firebase Admin credentials in .env.local");
    process.exit(1);
  }
}
const db = getFirestore();

// --- source data -------------------------------------------------------------
const raw = readFileSync(join(PACKAGE_DIR, "course_data.js"), "utf8")
  .replace(/^window\.EFVS_DATA=/, "")
  .replace(/;\s*$/, "");
const data = JSON.parse(raw);

const questions = data.questions;
const figureQuestions = questions.filter((q) => q.image);
console.log(
  `Loaded ${data.modules.length} modules, ${questions.length} questions ` +
    `(${figureQuestions.length} figure-referencing, imported text-only)`
);

// --- storyboard cleanup ------------------------------------------------------
const STRIP_LINE =
  /^\*\*(instructor opening|production direction|delivery|planned runtime|target runtime|visual|narration|b-roll|tts)[^:]*:\*\*/i;

function cleanStoryboard(md) {
  const kept = [];
  const dropped = [];
  for (const line of md.split(/\r?\n/)) {
    if (STRIP_LINE.test(line.trim())) {
      dropped.push(line.trim());
      continue;
    }
    kept.push(line);
  }
  return { text: kept.join("\n"), dropped };
}

// --- quiz markdown builder (parseQuizContent grammar) ------------------------
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

function buildQuizMarkdown(title, qs, { questionsCount, maxAttempts } = {}) {
  const lines = [
    `# ${title}`,
    "",
    `Passing Score: ${PASSING_SCORE}%`,
    "Randomize: true",
  ];
  if (questionsCount) lines.push(`Questions: ${questionsCount}`);
  if (maxAttempts) lines.push(`Max Attempts: ${maxAttempts}`);
  lines.push("");
  qs.forEach((q, i) => {
    lines.push(`### Question ${i + 1}. ${q.question}`);
    q.choices.forEach((choice, ci) => {
      const mark = ci === q.answer_index ? " ✓" : "";
      lines.push(`${LETTERS[ci]}) ${choice}${mark}`);
    });
    const explanation = [q.explanation, q.source && `Source: ${q.source}`]
      .filter(Boolean)
      .join(" ");
    if (explanation) lines.push(`*${explanation}*`);
    lines.push("");
  });
  return lines.join("\n");
}

// --- helpers -----------------------------------------------------------------
const generateSlug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

async function addLesson(lesson) {
  const ref = db.collection("courseLessons").doc();
  await ref.set({
    id: ref.id,
    moduleId: lesson.moduleId,
    courseId: lesson.courseId,
    title: lesson.title,
    slug: generateSlug(lesson.title),
    description: lesson.description ?? null,
    contentType: lesson.contentType,
    videoUrl: null,
    videoDurationSeconds: null,
    textContent: lesson.textContent ?? null,
    downloadUrl: null,
    contentUrl: null,
    contentHtml: null,
    scormItemId: null,
    quizId: null,
    gptConfig: null,
    interviewConfig: null,
    imageId: lesson.imageId ?? null,
    imageUrl: lesson.imageUrl ?? null,
    isPreview: lesson.isPreview ?? false,
    sortOrder: lesson.sortOrder ?? 0,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return ref.id;
}

// --- clean previous AC1RC4 import --------------------------------------------
const previous = await db
  .collection("courses")
  .where("code", "==", COURSE_CODE)
  .get();
for (const docSnap of previous.docs) {
  const cid = docSnap.id;
  for (const coll of ["courseModules", "courseLessons"]) {
    const snap = await db.collection(coll).where("courseId", "==", cid).get();
    for (const d of snap.docs) await d.ref.delete();
  }
  await docSnap.ref.delete();
  console.log(`Replaced prior ${COURSE_CODE} course ${cid}`);
}

// --- title-card SVGs -> images collection ------------------------------------
const graphics = await readdir(join(PACKAGE_DIR, "graphics"));
const imageIdByModule = new Map();
for (const f of graphics) {
  const m = f.match(/^(M\d{2})_TITLE\.svg$/i);
  if (!m) continue;
  const moduleId = m[1].toUpperCase();
  const svg = readFileSync(join(PACKAGE_DIR, "graphics", f));
  const ref = await db.collection("images").add({
    name: `AC1 RC4 ${moduleId} title card`,
    category: "lesson",
    mimeType: "image/svg+xml",
    base64Data: svg.toString("base64"),
    size: svg.length,
    isActive: true,
    createdAt: FieldValue.serverTimestamp(),
    createdBy: "import-ac1-rc4-native",
  });
  imageIdByModule.set(moduleId, ref.id);
}
console.log(`Uploaded ${imageIdByModule.size} module title cards to images`);

// --- course ------------------------------------------------------------------
const sourceCourse = await db
  .collection("courses")
  .where("code", "==", "AC1")
  .limit(1)
  .get();
const source = sourceCourse.empty ? null : sourceCourse.docs[0].data();

const title = data.course.title;
const courseRef = db.collection("courses").doc();
await courseRef.set({
  id: courseRef.id,
  code: COURSE_CODE,
  title,
  slug: generateSlug(`${title} RC4`),
  description:
    `${title} — delivered as EFVS native lessons with per-module knowledge checks, two stratified practice exams, and a randomized 60-question final examination.`,
  shortDescription:
    "FAA Part 107 Remote Pilot knowledge-test preparation — native EFVS lessons, quizzes, practice exams, and a 60-question final exam.",
  thumbnailUrl: null,
  thumbnailImageId: null,
  previewVideoUrl: null,
  categoryId: source?.categoryId ?? null,
  category: source?.category || "Part 107",
  instructorName: "EFVS UAS Training Academy",
  instructorBio: source?.instructorBio ?? null,
  instructorImageUrl: null,
  difficultyLevel: "intermediate",
  estimatedDurationMinutes: data.course.planned_duration_minutes ?? 900,
  estimatedHours: Math.round((data.course.planned_duration_minutes ?? 900) / 60),
  minSubscriptionTierId: null,
  isFeatured: source?.isFeatured ?? false,
  isPublished: PUBLISH,
  publishedAt: PUBLISH ? FieldValue.serverTimestamp() : null,
  tags: source?.tags ?? ["part-107", "drone", "faa", "remote-pilot"],
  learningOutcomes: data.modules.map(
    (m) => `${m.id}: Apply ${m.title} to FAA knowledge-test questions`
  ),
  prerequisites: [],
  prerequisiteCourseIds: source?.prerequisiteCourseIds ?? [],
  enrollmentCount: 0,
  priceInCents: source?.priceInCents ?? source?.priceCents ?? 14900,
  compareAtPriceInCents: source?.compareAtPriceInCents ?? null,
  isFree: false,
  stripePriceId: null,
  stripeProductId: null,
  // Legacy mirrors
  format: "native",
  purchaseMode: source?.purchaseMode || "checkout",
  priceCents: source?.priceInCents ?? source?.priceCents ?? 14900,
  currency: source?.currency || "usd",
  published: PUBLISH,
  displayOrder: (source?.displayOrder ?? 1) + 2,
  passingScore: PASSING_SCORE,
  maxAttempts: 0,
  imageUrl: source?.imageUrl || "",
  createdAt: FieldValue.serverTimestamp(),
  updatedAt: FieldValue.serverTimestamp(),
});
const courseId = courseRef.id;
console.log(
  `Created course ${COURSE_CODE} (${courseId}): ${title} [${PUBLISH ? "published" : "unpublished — pass --publish to release"}]`
);

// --- modules + lessons + knowledge checks ------------------------------------
let lessonCount = 0;
let quizCount = 0;
let totalDropped = 0;

for (const [index, mod] of data.modules.entries()) {
  const modRef = db.collection("courseModules").doc();
  await modRef.set({
    id: modRef.id,
    courseId,
    title: `${mod.id} — ${mod.title}`,
    description: `Estimated time: ${mod.minutes} minutes`,
    sortOrder: index + 1,
    createdAt: FieldValue.serverTimestamp(),
  });

  const imageId = imageIdByModule.get(mod.id);
  const { text, dropped } = cleanStoryboard(mod.markdown);
  totalDropped += dropped.length;
  const imageMd = imageId
    ? `![${mod.title}](/api/images/${imageId})\n\n`
    : "";
  await addLesson({
    moduleId: modRef.id,
    courseId,
    title: `${mod.id}: ${mod.title}`,
    description: `Estimated time: ${mod.minutes} minutes`,
    contentType: "text",
    textContent: `${imageMd}${text}`,
    imageId: imageId ?? null,
    imageUrl: imageId ? `/api/images/${imageId}` : null,
    sortOrder: 1,
  });
  lessonCount++;

  const moduleQuestions = questions.filter((q) => q.module === mod.id);
  if (moduleQuestions.length) {
    await addLesson({
      moduleId: modRef.id,
      courseId,
      title: `${mod.id} Knowledge Check`,
      description: `${Math.min(QUIZ_PER_ATTEMPT, moduleQuestions.length)} randomized questions from a ${moduleQuestions.length}-question pool. Passing score: ${PASSING_SCORE}%.`,
      contentType: "quiz",
      textContent: buildQuizMarkdown(
        `${mod.id} Knowledge Check`,
        moduleQuestions,
        { questionsCount: Math.min(QUIZ_PER_ATTEMPT, moduleQuestions.length) }
      ),
      sortOrder: 2,
    });
    quizCount++;
  }
  console.log(
    `  ${mod.id} "${mod.title}" → text lesson (${dropped.length} storyboard lines stripped) + ${moduleQuestions.length} quiz questions`
  );
}

// --- practice exams + final exam ---------------------------------------------
const examModRef = db.collection("courseModules").doc();
await examModRef.set({
  id: examModRef.id,
  courseId,
  title: "Practice Exams & Final Examination",
  description:
    "Two stratified practice exams plus the randomized 60-question final examination. Passing score: 80%.",
  sortOrder: data.modules.length + 1,
  createdAt: FieldValue.serverTimestamp(),
});

// Stratified disjoint split: first half of each module's pool -> A, rest -> B
const poolA = [];
const poolB = [];
for (const mod of data.modules) {
  const pool = questions.filter((q) => q.module === mod.id);
  const half = Math.ceil(pool.length / 2);
  poolA.push(...pool.slice(0, half));
  poolB.push(...pool.slice(half));
}

await addLesson({
  moduleId: examModRef.id,
  courseId,
  title: "Practice Exam A",
  description: `${EXAM_PER_ATTEMPT} randomized questions per attempt from a ${poolA.length}-question stratified pool. Unlimited attempts.`,
  contentType: "quiz",
  textContent: buildQuizMarkdown("Practice Exam A", poolA, {
    questionsCount: EXAM_PER_ATTEMPT,
  }),
  sortOrder: 1,
});
await addLesson({
  moduleId: examModRef.id,
  courseId,
  title: "Practice Exam B",
  description: `${EXAM_PER_ATTEMPT} randomized questions per attempt from a ${poolB.length}-question stratified pool (disjoint from Exam A). Unlimited attempts.`,
  contentType: "quiz",
  textContent: buildQuizMarkdown("Practice Exam B", poolB, {
    questionsCount: EXAM_PER_ATTEMPT,
  }),
  sortOrder: 2,
});
await addLesson({
  moduleId: examModRef.id,
  courseId,
  title: "AC1 Final Examination",
  description: `${EXAM_PER_ATTEMPT} randomized questions from the full ${questions.length}-question bank. Passing score: ${PASSING_SCORE}%. 3 attempts.`,
  contentType: "quiz",
  textContent: buildQuizMarkdown("AC1 Final Examination", questions, {
    questionsCount: EXAM_PER_ATTEMPT,
    maxAttempts: 3,
  }),
  sortOrder: 3,
});

console.log(`\nDone.`);
console.log(`  courseId        : ${courseId}`);
console.log(`  modules         : ${data.modules.length} + 1 exam module`);
console.log(`  text lessons    : ${lessonCount} (${totalDropped} storyboard lines stripped)`);
console.log(`  knowledge checks: ${quizCount}`);
console.log(`  exam pools      : A=${poolA.length}, B=${poolB.length}, final=${questions.length}`);
console.log(`  figure questions: ${figureQuestions.map((q) => q.id).join(", ") || "none"} (text-only)`);
process.exit(0);
