/**
 * Map the EFVS AC1 SCORM package content onto the platform's native LMS
 * structure: a `format: "native"` course, one courseModule per package module,
 * a per-module quiz bank, and a course-level final exam.
 *
 * Source: scorm-content/scorm/SGQLcvEypDxpmTXyvWlv/course_data.js
 *   - modules[]: { id, title, minutes, markdown }
 *   - questions[]: { id, module, question, choices, answer_index, explanation, source }
 *
 * Behavior:
 *   - Creates a fresh course with code AC1N (title from the package manifest).
 *     Re-running replaces the previously imported AC1N course and its content.
 *   - Converts each module's markdown lesson into contentHtml and uploads the
 *     module's title-card SVG into the `images` collection (Firestore-hosted).
 *   - Builds one `quiz` bank per module (questionsPerAttempt = 10, randomized)
 *     plus a course-level `exam` bank drawing 60 randomized questions.
 *   - Excludes questions that reference FAA figures (the quiz player is
 *     text-only).
 *
 * Usage: node scripts/import-ac1-native.mjs
 */

import { readFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const PACKAGE_DIR = join(ROOT, "scorm-content", "scorm", "SGQLcvEypDxpmTXyvWlv");
const COURSE_CODE = "AC1N";
const QUIZ_PER_ATTEMPT = 10;
const EXAM_PER_ATTEMPT = 60;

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

// --- markdown -> HTML --------------------------------------------------------
const esc = (s) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inline = (s) =>
  esc(s)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>");

function markdownToHtml(md) {
  const out = [];
  let list = null;
  const closeList = () => {
    if (list) {
      out.push(`</${list}>`);
      list = null;
    }
  };
  for (const line of md.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) {
      closeList();
      continue;
    }
    const h = t.match(/^(#{1,4})\s+(.*)/);
    if (h) {
      closeList();
      const level = Math.min(h[1].length + 2, 6); // # -> h3, ## -> h4
      out.push(`<h${level}>${inline(h[2])}</h${level}>`);
      continue;
    }
    const ol = t.match(/^\d+\.\s+(.*)/);
    if (ol) {
      if (list !== "ol") {
        closeList();
        out.push("<ol>");
        list = "ol";
      }
      out.push(`<li>${inline(ol[1])}</li>`);
      continue;
    }
    const ul = t.match(/^[-•]\s+(.*)/);
    if (ul) {
      if (list !== "ul") {
        closeList();
        out.push("<ul>");
        list = "ul";
      }
      out.push(`<li>${inline(ul[1])}</li>`);
      continue;
    }
    closeList();
    out.push(`<p>${inline(t)}</p>`);
  }
  closeList();
  return out.join("\n");
}

// --- figure-referencing questions (quiz player is text-only) -----------------
const isFigureQuestion = (q) =>
  /figure\s*\d+|faa-ct-8080|refer to (the )?(figure|chart|diagram)/i.test(
    q.question
  );

const usable = data.questions.filter((q) => !isFigureQuestion(q));
const excluded = data.questions.filter(isFigureQuestion);
console.log(
  `Questions: ${data.questions.length} total, ${excluded.length} figure-referencing excluded → ${usable.length} usable`
);
excluded.forEach((q) =>
  console.log(`  excluded #${q.id}: ${q.question.slice(0, 80)}…`)
);

const toQuizQuestion = (q) => ({
  id: `src_${q.id}`,
  question: q.question,
  options: q.choices,
  correctIndex: q.answer_index,
  explanation: [q.explanation, q.source && `Source: ${q.source}`]
    .filter(Boolean)
    .join(" "),
});

// --- clean previous AC1N import ---------------------------------------------
const previous = await db
  .collection("courses")
  .where("code", "==", COURSE_CODE)
  .get();
for (const docSnap of previous.docs) {
  const cid = docSnap.id;
  for (const coll of ["courseModules", "questionBanks"]) {
    const snap = await db.collection(coll).where("courseId", "==", cid).get();
    for (const d of snap.docs) await d.ref.delete();
  }
  await docSnap.ref.delete();
  console.log(`Replaced prior ${COURSE_CODE} course ${cid}`);
}

// --- title-card SVGs -> images collection ------------------------------------
const graphics = await readdir(join(PACKAGE_DIR, "graphics"));
const titleSvgByModule = new Map();
for (const f of graphics) {
  const m = f.match(/^(M\d{2})_TITLE\.svg$/i);
  if (m) titleSvgByModule.set(m[1].toUpperCase(), f);
}

const imageIdByModule = new Map();
for (const [moduleId, file] of titleSvgByModule) {
  const svg = readFileSync(join(PACKAGE_DIR, "graphics", file));
  const ref = await db.collection("images").add({
    name: `AC1 ${moduleId} title card`,
    category: "lesson",
    mimeType: "image/svg+xml",
    base64Data: svg.toString("base64"),
    size: svg.length,
    isActive: true,
    createdAt: FieldValue.serverTimestamp(),
    createdBy: "import-ac1-native",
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

const courseRef = await db.collection("courses").add({
  code: COURSE_CODE,
  title: data.course.title,
  description:
    `${data.course.title} — delivered as EFVS native lessons with per-module knowledge checks and a randomized final examination.`,
  shortDescription:
    "FAA Part 107 Remote Pilot knowledge-test preparation — native EFVS lessons, quizzes, and a 60-question final exam.",
  category: source?.category || "Part 107",
  estimatedHours: Math.round((data.course.planned_duration_minutes || 0) / 60),
  format: "native",
  purchaseMode: source?.purchaseMode || "checkout",
  priceCents: source?.priceCents ?? 0,
  currency: source?.currency || "usd",
  published: true,
  publishedAt: FieldValue.serverTimestamp(),
  displayOrder: (source?.displayOrder ?? 1) + 1,
  passingScore: data.course.assessment_model?.efvs_passing_score_percent ?? 80,
  maxAttempts: source?.maxAttempts ?? 3,
  imageUrl: source?.imageUrl || "",
  createdAt: FieldValue.serverTimestamp(),
  updatedAt: FieldValue.serverTimestamp(),
});
const courseId = courseRef.id;
console.log(`Created course ${COURSE_CODE} (${courseId}): ${data.course.title}`);

// --- modules + quizzes -------------------------------------------------------
let quizCount = 0;
for (const [index, mod] of data.modules.entries()) {
  const imageId = imageIdByModule.get(mod.id);
  const imageTag = imageId
    ? `<p><img src="/api/images/${imageId}" alt="${mod.title}" style="width:100%;max-width:720px;border-radius:8px" /></p>`
    : "";
  const modRef = await db.collection("courseModules").add({
    courseId,
    title: `${mod.id}: ${mod.title}`,
    description: `Estimated time: ${mod.minutes} minutes`,
    order: index + 1,
    type: "document",
    contentHtml: `${imageTag}\n${markdownToHtml(mod.markdown)}`,
    ...(imageId ? { imageId, imageUrl: `/api/images/${imageId}` } : {}),
    createdAt: FieldValue.serverTimestamp(),
  });

  const moduleQuestions = usable
    .filter((q) => q.module === mod.id)
    .map(toQuizQuestion);
  if (moduleQuestions.length) {
    await db.collection("questionBanks").add({
      courseId,
      moduleId: modRef.id,
      title: `${mod.id} Knowledge Check`,
      type: "quiz",
      questions: moduleQuestions,
      randomize: true,
      questionsPerAttempt: Math.min(QUIZ_PER_ATTEMPT, moduleQuestions.length),
      createdAt: FieldValue.serverTimestamp(),
    });
    quizCount++;
  }
  console.log(
    `  ${mod.id} "${mod.title}" → lesson + ${moduleQuestions.length} quiz questions`
  );
}

// --- final exam --------------------------------------------------------------
await db.collection("questionBanks").add({
  courseId,
  title: "AC1 Final Examination",
  type: "exam",
  questions: usable.map(toQuizQuestion),
  randomize: true,
  questionsPerAttempt: Math.min(EXAM_PER_ATTEMPT, usable.length),
  createdAt: FieldValue.serverTimestamp(),
});

console.log(
  `Done: 12 lessons, ${quizCount} section quizzes, final exam (${usable.length}-question bank, ${Math.min(EXAM_PER_ATTEMPT, usable.length)} per attempt)`
);
