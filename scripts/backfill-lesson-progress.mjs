/**
 * Backfill lessonProgress docs written before the schema unification.
 *
 * Older docs only carry { isCompleted, completedAt, progressSeconds }; this
 * adds the canonical fields the completion/exam-gate logic reads:
 *   - moduleId          (resolved from the lesson doc)
 *   - status            ("completed" when isCompleted, else "in-progress")
 *   - timeSpentSeconds  (mirrors progressSeconds)
 *   - firebaseUid       (resolved from the enrollment doc)
 *   - updatedAt
 *
 * Usage:
 *   node scripts/backfill-lesson-progress.mjs           # dry run
 *   node scripts/backfill-lesson-progress.mjs --write   # apply
 */
import { getDb } from "./lib/admin-init.mjs";
import { FieldValue } from "firebase-admin/firestore";

const WRITE = process.argv.includes("--write");
const db = getDb();

const progressSnap = await db.collection("lessonProgress").get();
const lessonCache = new Map();
const enrollmentCache = new Map();

async function getLesson(id) {
  if (!lessonCache.has(id)) {
    const snap = await db.collection("courseLessons").doc(id).get();
    lessonCache.set(id, snap.exists ? snap.data() : null);
  }
  return lessonCache.get(id);
}

async function getEnrollment(id) {
  if (!enrollmentCache.has(id)) {
    const snap = await db.collection("enrollments").doc(id).get();
    enrollmentCache.set(id, snap.exists ? snap.data() : null);
  }
  return enrollmentCache.get(id);
}

let scanned = 0;
let needsUpdate = 0;
let missingLesson = 0;
let batch = db.batch();
let batchSize = 0;
const flush = async () => {
  if (batchSize === 0) return;
  if (WRITE) await batch.commit();
  batch = db.batch();
  batchSize = 0;
};

for (const doc of progressSnap.docs) {
  scanned++;
  const d = doc.data();
  if (d.moduleId && d.status && d.updatedAt) continue;

  const updates = { updatedAt: FieldValue.serverTimestamp() };
  let changed = false;

  if (!d.status) {
    updates.status = d.isCompleted === true ? "completed" : d.completedAt ? "completed" : "in-progress";
    changed = true;
  }
  if (d.timeSpentSeconds === undefined && d.progressSeconds !== undefined) {
    updates.timeSpentSeconds = d.progressSeconds;
    changed = true;
  }
  if (d.lessonId && !d.moduleId) {
    const lesson = await getLesson(d.lessonId);
    if (lesson) {
      updates.moduleId = lesson.moduleId ?? null;
      changed = true;
    } else {
      missingLesson++;
    }
  }
  if (!d.firebaseUid && d.enrollmentId) {
    const enrollment = await getEnrollment(d.enrollmentId);
    if (enrollment?.firebaseUid) {
      updates.firebaseUid = enrollment.firebaseUid;
      changed = true;
    }
  }

  if (!changed) continue;
  needsUpdate++;
  batch.update(doc.ref, updates);
  batchSize++;
  if (batchSize >= 400) await flush();
}

await flush();

console.log(
  `${WRITE ? "Applied" : "Dry run"}: ${scanned} scanned, ${needsUpdate} ${WRITE ? "updated" : "would update"}` +
    (missingLesson ? `, ${missingLesson} skipped (lesson doc missing)` : "")
);
