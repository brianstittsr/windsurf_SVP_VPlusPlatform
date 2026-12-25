/**
 * Enrollment schema migration — legacy -> ported LMS shape (dual-write).
 *
 * For every enrollments doc, ensures the ported fields exist and stay
 * consistent with the legacy fields:
 *   progressPercentage  <- progressPercent (default 0)
 *   completedAt         <- status === "completed" ? existing completedAt || now : null
 *   status              <- completedAt ? "completed" : (status || "active")
 *   progressPercent     <- progressPercentage if legacy field missing
 *   certificateIssuedAt / certificateId / lastAccessedAt default to null
 *
 * Idempotent — safe to re-run. Usage: node scripts/migrate-enrollments-v2.mjs
 */
import { getDb } from "./lib/admin-init.mjs";
import { Timestamp } from "firebase-admin/firestore";

const apply = process.argv.includes("--apply");
const db = getDb();
const snap = await db.collection("enrollments").get();
console.log(`scanning ${snap.size} enrollments`);

let updated = 0;
let batch = db.batch();
let batchSize = 0;
for (const docSnap of snap.docs) {
  const d = docSnap.data();
  const updates = {};

  // progressPercentage <-> progressPercent mirror
  if (typeof d.progressPercentage !== "number") {
    updates.progressPercentage = typeof d.progressPercent === "number" ? d.progressPercent : 0;
  }
  if (typeof d.progressPercent !== "number") {
    updates.progressPercent = typeof d.progressPercentage === "number" ? d.progressPercentage : 0;
  }

  // completedAt <-> status mirror
  const inactive = d.status && !["active", "completed"].includes(d.status);
  const completed = !inactive && (Boolean(d.completedAt) || d.status === "completed");
  if (completed && !d.completedAt) updates.completedAt = Timestamp.now();
  if (completed && d.status !== "completed") updates.status = "completed";
  if (!completed && !d.status) updates.status = "active";
  if (d.completedAt === undefined && !completed) updates.completedAt = null;

  // ported certificate fields default
  if (d.certificateIssuedAt === undefined) updates.certificateIssuedAt = null;
  if (d.certificateId === undefined) updates.certificateId = null;
  if (d.lastAccessedAt === undefined) updates.lastAccessedAt = null;

  if (Object.keys(updates).length > 0) {
    if (apply) {
      batch.update(docSnap.ref, updates);
      batchSize++;
      if (batchSize === 400) {
        await batch.commit();
        batch = db.batch();
        batchSize = 0;
      }
    }
    updated++;
    console.log(`  ${docSnap.id}: +${Object.keys(updates).join(", ")}`);
  }
}

if (apply && batchSize > 0) await batch.commit();
console.log(`${apply ? "applied" : "dry run"}: ${updated} updates, ${snap.size - updated} already consistent`);
process.exit(0);
