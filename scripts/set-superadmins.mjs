/**
 * One-off script: grant admin role to superadmin emails.
 *
 * For each SUPER_ADMIN_EMAILS entry:
 *  1. Find (or create) the teamMembers doc by email and set role: "admin".
 *  2. If a Firebase Auth user exists for the email, link firebaseUid on the
 *     teamMember doc and upsert roles/{uid} with role: "admin" so the
 *     Firestore rules' isAdmin() check (roles/{uid}.role == 'admin') applies.
 *
 * Loads credentials from .env.local using the same env vars as lib/firebase-admin.ts.
 * Run: node scripts/set-superadmins.mjs
 */

import { FieldValue } from "firebase-admin/firestore";
import { getDb, getAdminAuth } from "./lib/admin-init.mjs";

const SUPER_ADMIN_EMAILS = [
  "bstitt@strategicvalueplus.com",
  "mhundal@strategicvalueplus.com",
];

const db = getDb();
const auth = getAdminAuth();

const findTeamMemberByEmail = async (email) => {
  const target = email.toLowerCase().trim();
  const snap = await db.collection("teamMembers").get();
  for (const docSnap of snap.docs) {
    const data = docSnap.data();
    const primary = (data.emailPrimary || "").toLowerCase().trim();
    const secondary = (data.emailSecondary || "").toLowerCase().trim();
    if (primary === target || secondary === target) {
      return { id: docSnap.id, ...data };
    }
  }
  return null;
};

for (const email of SUPER_ADMIN_EMAILS) {
  console.log(`\n=== ${email} ===`);

  let teamMember = await findTeamMemberByEmail(email);
  if (teamMember) {
    await db.collection("teamMembers").doc(teamMember.id).update({
      role: "admin",
      updatedAt: FieldValue.serverTimestamp(),
    });
    console.log(`teamMembers/${teamMember.id}: role set to "admin" (was "${teamMember.role}")`);
  } else {
    const ref = await db.collection("teamMembers").add({
      firstName: "",
      lastName: "Hundal",
      emailPrimary: email,
      expertise: "",
      role: "admin",
      status: "active",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    teamMember = { id: ref.id };
    console.log(`teamMembers/${ref.id}: created new doc with role "admin"`);
  }

  // Link auth user (if one exists) and grant rules-level admin via users/{uid}
  let uid = teamMember.firebaseUid || null;
  if (!uid) {
    try {
      const authUser = await auth.getUserByEmail(email);
      uid = authUser.uid;
      await db.collection("teamMembers").doc(teamMember.id).update({
        firebaseUid: uid,
        updatedAt: FieldValue.serverTimestamp(),
      });
      console.log(`Linked firebaseUid ${uid} on teamMembers/${teamMember.id}`);
    } catch (err) {
      if (err?.code === "auth/user-not-found") {
        console.log("No Firebase Auth account for this email yet");
      } else if (err?.code === "auth/configuration-not-found") {
        console.log("Firebase Auth is not initialized on this project yet");
      } else {
        throw err;
      }
    }
  }

  if (uid) {
    await db.collection("roles").doc(uid).set(
      { role: "admin", firebaseUid: uid, email, updatedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
    console.log(`roles/${uid}: upserted with role "admin" (drives isAdmin() in firestore.rules)`);
  } else {
    console.log("Skipped roles doc — no auth UID known yet. Re-run after this user signs up/in.");
  }
}

console.log("\nDone.");
