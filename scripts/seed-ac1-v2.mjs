/**
 * AC1 v2 reseed — course -> module -> lesson hierarchy.
 *
 * Wipes courseModules, courseLessons, and lessonProgress (clean slate), then
 * rebuilds AC1N from the SCORM package's course_data.js:
 *   - 12 courseModules (grouping only)
 *   - text lesson per internal "Lesson N" section (+ overview + wrap-up)
 *   - quiz lesson per module (markdown quiz format, ~10 questions)
 *   - 60-question final exam in M11
 *   - studentInterview intake lesson (M00) + gptLesson coach (M11)
 *
 * Usage: node scripts/seed-ac1-v2.mjs
 */
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { getDb } from "./lib/admin-init.mjs";
import { createHash } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DATA_FILE = resolve(ROOT, "scorm-content/scorm/SGQLcvEypDxpmTXyvWlv/course_data.js");
const COURSE_CODE = "AC1N";
const QUIZ_PER_MODULE = 10;
const FINAL_EXAM_COUNT = 60;
const PRODUCTION_DIRECTION = "**Production direction:** Keep the presenter on screen for the introduction and decision summary. Use technical visuals for the substantive explanation. Avoid decorative AI imagery where an FAA chart, schematic, or original EFVS diagram is more credible.";
let normalizedSourceLines = 0;

function cleanLessonText(text) {
  return text.split("\n").filter((line) => line.trim() !== PRODUCTION_DIRECTION).join("\n");
}

function slugify(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 80);
}

function loadCourseData() {
  const raw = readFileSync(DATA_FILE, "utf8");
  const m = raw.match(/=\s*(\{[\s\S]*\})\s*;?\s*$/);
  const data = JSON.parse(m[1]);
  const mods = [];
  const walk = (o) => {
    if (Array.isArray(o)) return o.forEach(walk);
    if (o && typeof o === "object") {
      if (o.markdown && o.id && /^M\d\d$/.test(o.id) && !mods.find((x) => x.id === o.id)) {
        normalizedSourceLines += o.markdown.split("\n").filter((line) => line.trim() === PRODUCTION_DIRECTION).length;
        mods.push({ ...o, markdown: cleanLessonText(o.markdown) });
      }
      Object.values(o).forEach(walk);
    }
  };
  walk(data);
  const questions = [];
  const walkQ = (o) => {
    if (Array.isArray(o)) return o.forEach(walkQ);
    if (o && typeof o === "object") {
      if (Array.isArray(o.questions)) questions.push(...o.questions);
      Object.values(o).forEach(walkQ);
    }
  };
  walkQ(data);
  const seen = new Set();
  return {
    modules: mods.sort((a, b) => a.id.localeCompare(b.id)),
    questions: questions.filter((q) => (seen.has(q.id + q.module) ? false : seen.add(q.id + q.module))),
  };
}

function quizMarkdown(title, qs, passing = 80) {
  const lines = [`# ${title}`, `Passing Score: ${passing}%`, ""];
  qs.forEach((q, i) => {
    lines.push(`### Q${i + 1}: ${q.question}`);
    q.choices.forEach((c, ci) => lines.push(`${"ABCDEF"[ci]}) ${c}${ci === q.answer_index ? " ✓" : ""}`));
    if (q.explanation) lines.push(`*${q.explanation}*`);
    lines.push("");
  });
  return lines.join("\n");
}

async function wipeCollection(db, name) {
  const snap = await db.collection(name).get();
  let n = 0;
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = db.batch();
    snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
    await batch.commit();
    n += Math.min(400, snap.docs.length - i);
  }
  console.log(`wiped ${n} docs from ${name}`);
}

const { modules, questions } = loadCourseData();
console.log(`parsed ${modules.length} modules, ${questions.length} questions`);

if (process.argv.length === 3 && ["--audit-content", "--clean-content"].includes(process.argv[2])) {
  const apply = process.argv[2] === "--clean-content";
  const pattern = /\bstoryboards?\b|\bpresenter\b|\bcues?\b|\bSCO\s+navigation\b|\b(?:narrator|voice[ -]?over)\b|\b(?:click|press|select|tap)\s+(?:the\s+)?["“']?(?:next|previous|continue)["”']?\s*(?:button|to\s+(?:continue|proceed))?/i;
  let candidates = 0;
  let retainedAviationCues = 0;
  let patchedLessons = 0;
  const scan = (location, text) => {
    if (typeof text !== "string") return;
    for (const [index, line] of text.split(/\r?\n/).entries()) {
      if (!pattern.test(line)) continue;
      if (line === "The updated FAA knowledge-test presentation places the chart excerpt directly beside the question. Your task is to extract only the information needed from the displayed image: airspace class and limits, airport communications, obstacle elevations, terrain/elevation cues, and other chart symbols.") {
        retainedAviationCues++;
        continue;
      }
      candidates++;
      console.log(JSON.stringify({ location, line: index + 1, text: line.slice(0, 500) }));
    }
  };
  for (const sourceModule of modules) {
    scan(`source:${sourceModule.id}:title`, sourceModule.title);
    scan(`source:${sourceModule.id}:markdown`, sourceModule.markdown);
  }
  for (const [index, question] of questions.entries()) {
    scan(`source:question:${index}`, [question.question, ...(question.choices || []), question.explanation].filter(Boolean).join("\n"));
  }
  const auditDb = getDb();
  if (auditDb.projectId !== "dvn-efvs-eagle-flight") throw new Error("Content audit requires the approved EFVS project");
  const courses = await auditDb.collection("courses").where("code", "==", COURSE_CODE).get();
  if (courses.empty) throw new Error("AC1N course not found; live coverage is incomplete");
  let liveLessons = 0;
  for (const course of courses.docs) {
    const lessons = await auditDb.collection("courseLessons").where("courseId", "==", course.id).get();
    liveLessons += lessons.size;
    for (const lesson of lessons.docs) {
      let data = lesson.data();
      if (apply && data.contentType === "text" && typeof data.textContent === "string" && cleanLessonText(data.textContent) !== data.textContent) {
        const auditRef = auditDb.collection("auditLogs").doc();
        const patched = await auditDb.runTransaction(async (transaction) => {
          const fresh = await transaction.get(lesson.ref);
          const original = fresh.get("textContent");
          if (fresh.get("courseId") !== course.id || fresh.get("contentType") !== "text" || typeof original !== "string") return false;
          const cleaned = cleanLessonText(original);
          if (cleaned === original) return false;
          const removedLines = original.split("\n").flatMap((text, index) => text.trim() === PRODUCTION_DIRECTION ? [{ index, text }] : []);
          const now = Timestamp.now();
          transaction.update(lesson.ref, { textContent: cleaned, updatedAt: now });
          transaction.create(auditRef, {
            actorId: "phase4-content-cleanup", action: "course.lesson.content_cleanup",
            entityType: "courseLesson", entityId: lesson.id, createdAt: now,
            metadata: {
              courseId: course.id, field: "textContent", removedLines,
              beforeSha256: createHash("sha256").update(original).digest("hex"),
              afterSha256: createHash("sha256").update(cleaned).digest("hex"),
            },
          });
          return true;
        });
        if (patched) patchedLessons++;
        data = (await lesson.ref.get()).data() || {};
      }
      for (const field of ["title", "description", "textContent", "contentHtml"]) scan(`live:${lesson.id}:${field}`, data[field]);
    }
  }
  if (liveLessons === 0) throw new Error("No live lessons found; content audit coverage is incomplete");
  console.log(JSON.stringify({ mode: apply ? "scoped-content-cleanup" : "read-only-content-audit", sourceModules: modules.length, sourceQuestions: questions.length, normalizedSourceLines, liveCourses: courses.size, liveLessons, patchedLessons, candidates, retainedAviationCues, note: "Only exact production-direction lines are eligible for cleanup. Learner data is never changed; audit records preserve removed lines/positions and hashes." }));
  await auditDb.terminate();
  process.exit(candidates ? 2 : 0);
}
if (process.argv.length > 2) throw new Error("Use --audit-content (read-only) or --clean-content (scoped patch); no seed writes performed");

const db = getDb();
const courseSnap = await db.collection("courses").where("code", "==", COURSE_CODE).limit(1).get();
if (courseSnap.empty) {
  console.error(`course ${COURSE_CODE} not found`);
  process.exit(1);
}
const course = courseSnap.docs[0];
const courseId = course.id;
console.log(`courseId=${courseId}`);

for (const c of ["courseModules", "courseLessons", "lessonProgress"]) await wipeCollection(db, c);

const now = new Date();
const usedIds = new Set();
const pickQuestions = (moduleId, count, exclude = usedIds) => {
  const pool = questions.filter((q) => q.module === moduleId && !exclude.has(q.id + q.module));
  const picked = pool.slice(0, count);
  picked.forEach((q) => exclude.add(q.id + q.module));
  return picked;
};

let lessonCount = 0;
for (let mi = 0; mi < modules.length; mi++) {
  const mod = modules[mi];
  const modRef = db.collection("courseModules").doc();
  await modRef.set({
    id: modRef.id, courseId, title: `${mod.id}: ${mod.title}`,
    description: null, sortOrder: mi, createdAt: now,
  });
  const moduleId = modRef.id;

  const addLesson = async (data) => {
    const ref = db.collection("courseLessons").doc();
    lessonCount++;
    await ref.set({
      id: ref.id, moduleId, courseId, slug: slugify(data.title),
      description: data.description || null, isPreview: !!data.isPreview,
      imageId: null, imageUrl: null, videoUrl: null, videoDurationSeconds: null,
      downloadUrl: null, contentUrl: null, contentHtml: null,
      scormItemId: null, quizId: null,
      gptConfig: null, interviewConfig: null,
      createdAt: now, updatedAt: now,
      sortOrder: data.sortOrder ?? lessonCount,
      textContent: null,
      ...data,
      sortOrder: data.sortOrder ?? lessonCount,
    });
  };

  // M00 intake interview
  if (mod.id === "M00") {
    await addLesson({
      title: "Welcome — Tell Us How You Learn",
      contentType: "studentInterview",
      description: "A short conversational intake so your AI tutor can adapt to your learning style.",
      isPreview: true, sortOrder: 0,
      interviewConfig: {
        systemPrompt: "",
        minTurns: 4, maxTurns: 10, estimatedDurationMinutes: 5,
        audience: "adult", gradeBand: null, requiresGuardianConsent: false,
      },
    });
  }

  // Split markdown into sections on "## " headings
  const parts = mod.markdown.split(/(?=^## )/m);
  const preamble = parts[0] || "";
  const sections = parts.slice(1).map((p) => {
    const title = p.match(/^## (.+)$/m)?.[1]?.trim() || "Section";
    return { title, body: p };
  });
  const lessonSecs = sections.filter((s) => /lesson\s*\d/i.test(s.title));
  const tailSecs = sections.filter((s) => !/lesson\s*\d/i.test(s.title) && !/learning objective/i.test(s.title));

  let order = 1;
  if (preamble.trim().length > 150 || sections.some((s) => /learning objective/i.test(s.title))) {
    const objectives = sections.find((s) => /learning objective/i.test(s.title))?.body || "";
    await addLesson({
      title: `${mod.id}: Overview & Objectives`,
      contentType: "text", textContent: `${preamble.trim()}\n\n${objectives}`.trim(),
      sortOrder: order++,
    });
  }
  for (const s of lessonSecs) {
    await addLesson({
      title: `${mod.id} — ${s.title}`,
      contentType: "text", textContent: s.body.trim(), sortOrder: order++,
    });
  }
  if (tailSecs.length) {
    await addLesson({
      title: `${mod.id}: Scenario, Recap & References`,
      contentType: "text", textContent: tailSecs.map((s) => s.body).join("\n\n").trim(),
      sortOrder: order++,
    });
  }

  // Module quiz
  const quizQs = pickQuestions(mod.id, QUIZ_PER_MODULE);
  if (quizQs.length) {
    await addLesson({
      title: `${mod.id} Knowledge Check`,
      contentType: "quiz",
      textContent: quizMarkdown(`${mod.title} — Knowledge Check`, quizQs, 80),
      description: `${quizQs.length} questions · 80% to pass`,
      sortOrder: order++,
    });
  }

  // M11: GPT coach + final exam
  if (mod.id === "M11") {
    await addLesson({
      title: "AI Test-Prep Coach",
      contentType: "gptLesson",
      description: "Work through practice scenarios with your AI tutor before the final exam.",
      gptConfig: {
        topicArea: "FAA Part 107 remote pilot knowledge test",
        learningObjective: "Apply Part 107 regulations, airspace, weather, and operational rules to scenario-based test questions.",
        audience: "adult", gradeBand: null, prerequisites: [],
        tutorPersona: "custom",
        customPersonaInstructions:
          "You are an FAA Part 107 exam coach for adult remote pilot candidates. Use Socratic questioning on scenario problems, reference 14 CFR Part 107 and the ACS, and never just give answers — guide reasoning.",
        estimatedDurationMinutes: 25, maxHints: 3,
        requiresGuardianConsent: false, requiresInstructorReview: false,
        quizPassingPercentage: 80, rubricPassingScore: 70,
        maxTransferAttempts: 3, promptVersion: "1.0",
      },
      sortOrder: order++,
    });
    // balanced final: sample evenly across all modules, top up from pool
    const finalQs = [];
    const perModule = Math.floor(FINAL_EXAM_COUNT / modules.length);
    for (const m of modules) finalQs.push(...pickQuestions(m.id, perModule, new Set()));
    for (const q of questions) {
      if (finalQs.length >= FINAL_EXAM_COUNT) break;
      if (!finalQs.includes(q)) finalQs.push(q);
    }
    await addLesson({
      title: "Final Exam — Part 107 Practice (60 questions)",
      contentType: "quiz",
      textContent: quizMarkdown("Part 107 Practice Final Exam", finalQs.slice(0, FINAL_EXAM_COUNT), 80),
      description: "60 questions across all modules · 80% to pass",
      sortOrder: order++,
    });
  }
}

await db.collection("courses").doc(courseId).set(
  {
    estimatedDurationMinutes: modules.reduce((s, m) => s + (m.minutes || 0), 0),
    // Canonical ported fields — keep mirrored legacy fields consistent
    isPublished: true,
    published: true,
    isFree: false,
    priceInCents: 9900,
    priceCents: 9900,
    compareAtPriceInCents: 14900,
    compareAtPriceCents: 14900,
    updatedAt: now,
  },
  { merge: true }
);
console.log(`done: ${modules.length} modules, ${lessonCount} lessons on course ${courseId}`);
