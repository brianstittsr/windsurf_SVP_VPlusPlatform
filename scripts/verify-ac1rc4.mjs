/** Read-back verification for the AC1RC4 import. */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
for (const line of readFileSync(resolve(ROOT, ".env.local"), "utf8").split(/\r?\n/)) {
  const t = line.trim();
  if (!t || t.startsWith("#")) continue;
  const eq = t.indexOf("=");
  if (eq === -1) continue;
  const k = t.slice(0, eq).trim();
  let v = t.slice(eq + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  if (!(k in process.env)) process.env[k] = v;
}
const pick = (...n) => n.map((x) => process.env[x]).find(Boolean);
if (getApps().length === 0) {
  initializeApp({ credential: cert({
    projectId: pick("FIREBASE_PROJECT_ID", "FIREBASE_ADMIN_PROJECT_ID"),
    clientEmail: pick("FIREBASE_CLIENT_EMAIL", "FIREBASE_ADMIN_CLIENT_EMAIL"),
    privateKey: pick("FIREBASE_PRIVATE_KEY", "FIREBASE_ADMIN_PRIVATE_KEY")?.replace(/\\\\n/g, "\n").replace(/\\n/g, "\n"),
  }) });
}
const db = getFirestore();

const c = await db.collection("courses").where("code", "==", "AC1RC4").get();
if (c.empty) { console.error("AC1RC4 not found"); process.exit(1); }
const course = { id: c.docs[0].id, ...c.docs[0].data() };
console.log(`course: ${course.id} | ${course.title} | published=${course.isPublished}`);

const mods = (await db.collection("courseModules").where("courseId", "==", course.id).get())
  .docs.map((d) => d.data()).sort((a, b) => a.sortOrder - b.sortOrder);
const lessons = (await db.collection("courseLessons").where("courseId", "==", course.id).get())
  .docs.map((d) => d.data());

// parseQuizContent equivalent (subset)
const countQuestions = (tc) => (tc.match(/^###\s*(?:Question\s*\d+|Q\d+)/gim) || []).length;
const meta = (tc) => ({
  pass: tc.match(/Passing Score:\s*(\d+)%/i)?.[1],
  rand: /Randomize:\s*true/i.test(tc),
  count: tc.match(/^Questions:\s*(\d+)/im)?.[1],
  max: tc.match(/^Max Attempts:\s*(\d+)/im)?.[1],
});

for (const m of mods) {
  const ls = lessons.filter((l) => l.moduleId === m.id).sort((a, b) => a.sortOrder - b.sortOrder);
  console.log(`\n${m.sortOrder}. ${m.title}`);
  for (const l of ls) {
    if (l.contentType === "quiz") {
      const mm = meta(l.textContent);
      console.log(`   [quiz] ${l.title}: ${countQuestions(l.textContent)} in pool, serve ${mm.count}, pass ${mm.pass}%, rand=${mm.rand}, maxAttempts=${mm.max ?? "—"}`);
    } else {
      const hasImg = /^!\[/.test(l.textContent);
      const dirty = /\*\*(instructor opening|production direction|planned runtime|target runtime|delivery)/i.test(l.textContent);
      console.log(`   [text] ${l.title}: ${l.textContent.length} chars, titleImg=${hasImg}, residualProdNotes=${dirty}`);
    }
  }
}
process.exit(0);
