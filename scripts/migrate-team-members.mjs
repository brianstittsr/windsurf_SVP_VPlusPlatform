/**
 * One-off migration: backfill orphaned affiliate docs written to the
 * snake_case "team_members" collection into the canonical "teamMembers"
 * collection the app actually reads.
 *
 * For each team_members doc:
 *  1. If a teamMembers doc with the same emailPrimary (or firebaseUid) exists,
 *     merge missing fields into it and delete the orphan.
 *  2. Otherwise, recreate the doc in teamMembers (new ID) and delete the orphan.
 *
 * Loads credentials from .env.local (same vars as lib/firebase-admin.ts).
 * Run:    node scripts/migrate-team-members.mjs
 * Dry run: node scripts/migrate-team-members.mjs --dry-run
 */

import { FieldValue } from "firebase-admin/firestore";
import { getDb } from "./lib/admin-init.mjs";

const DRY_RUN = process.argv.includes("--dry-run");

const db = getDb();

const findExisting = async ({ email, firebaseUid }) => {
  const snap = await db.collection("teamMembers").get();
  for (const d of snap.docs) {
    const data = d.data();
    if (firebaseUid && data.firebaseUid === firebaseUid) return d;
    if (email && (data.emailPrimary || "").toLowerCase().trim() === email) return d;
  }
  return null;
};

const snap = await db.collection("team_members").get();
console.log(`Found ${snap.size} doc(s) in team_members${DRY_RUN ? " (dry run)" : ""}`);

let merged = 0;
let moved = 0;
let skipped = 0;

for (const docSnap of snap.docs) {
  const data = docSnap.data();
  const email = (data.emailPrimary || data.email || "").toLowerCase().trim();
  const existing = await findExisting({ email, firebaseUid: data.firebaseUid });

  if (existing) {
    // Merge only fields missing on the canonical doc
    const existingData = existing.data();
    const missing = {};
    for (const [k, v] of Object.entries(data)) {
      if (v !== undefined && v !== null && v !== "" && existingData[k] === undefined) {
        missing[k] = v;
      }
    }
    if (!DRY_RUN) {
      if (Object.keys(missing).length) {
        await existing.ref.update({ ...missing, updatedAt: FieldValue.serverTimestamp() });
      }
      await docSnap.ref.delete();
    }
    console.log(
      `${docSnap.id} (${email || "no email"}): merged ${Object.keys(missing).length} missing field(s) into teamMembers/${existing.id}, deleted orphan`
    );
    merged++;
    continue;
  }

  if (!email && !data.firebaseUid) {
    console.log(`${docSnap.id}: no email or firebaseUid — skipping (review manually)`);
    skipped++;
    continue;
  }

  if (!DRY_RUN) {
    await db.collection("teamMembers").add({
      ...data,
      emailPrimary: data.emailPrimary || data.email || null,
      migratedFrom: "team_members",
      updatedAt: FieldValue.serverTimestamp(),
    });
    await docSnap.ref.delete();
  }
  console.log(`${docSnap.id} (${email || data.firebaseUid}): moved to teamMembers`);
  moved++;
}

console.log(`\nDone${DRY_RUN ? " (dry run — nothing written)" : ""}: ${moved} moved, ${merged} merged, ${skipped} skipped`);
