/**
 * Import a SCORM package as a new course.
 *
 * Extracts the package to scorm-content/scorm/{packageId}/ (the filesystem
 * store used when Firebase Storage is not configured), parses imsmanifest.xml
 * for launch metadata, creates the scormPackages doc, and creates a new
 * `format: "scorm"` course linked to it.
 *
 * If the given zip is a wrapper (no imsmanifest.xml at the root) the script
 * picks the inner zip whose name is passed via --inner, or the first inner
 * *.zip if only one exists.
 *
 * Usage:
 *   node scripts/import-scorm.mjs <path-to-zip> [--inner <name.zip>] [--code AC1]
 *
 * Loads credentials from .env.local (same vars as lib/firebase-admin.ts).
 */

import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const LOCAL_SCORM_DIR = join(ROOT, "scorm-content");

// --- args -------------------------------------------------------------------
const args = process.argv.slice(2);
const zipPath = args[0];
const innerName = args.includes("--inner")
  ? args[args.indexOf("--inner") + 1]
  : null;
const courseCode = args.includes("--code")
  ? args[args.indexOf("--code") + 1]
  : "AC1";

if (!zipPath) {
  console.error(
    "Usage: node scripts/import-scorm.mjs <path-to-zip> [--inner <name.zip>] [--code AC1]"
  );
  process.exit(1);
}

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

// --- zip --------------------------------------------------------------------
let zip = await JSZip.loadAsync(readFileSync(zipPath));
let sourceName = basename(zipPath);

if (!zip.file("imsmanifest.xml")) {
  const inner = Object.values(zip.files).filter(
    (e) => !e.dir && e.name.toLowerCase().endsWith(".zip")
  );
  const chosen = innerName
    ? inner.find((e) => e.name === innerName || e.name.endsWith(innerName))
    : inner.length === 1
      ? inner[0]
      : null;
  if (!chosen) {
    console.error(
      `Wrapper zip — no imsmanifest.xml at root. Inner packages: ${inner
        .map((e) => e.name)
        .join(", ") || "none"}. Pass one with --inner.`
    );
    process.exit(1);
  }
  console.log(`Wrapper detected — using inner package: ${chosen.name}`);
  zip = await JSZip.loadAsync(await chosen.async("nodebuffer"));
  sourceName = chosen.name;
}

const manifestFile = zip.file("imsmanifest.xml");
if (!manifestFile) {
  console.error("imsmanifest.xml still missing inside the selected package");
  process.exit(1);
}
const manifest = await manifestFile.async("string");

// Same parsing logic as app/api/scorm/upload/route.ts
const schemaVersion = /2004/i.test(manifest) ? "2004" : "1.2";
const titleMatch =
  manifest.match(/<title>([^<]+)<\/title>/i) ||
  manifest.match(/<title><!\[CDATA\[([^\]]+)\]\]><\/title>/i);
const scoResource =
  manifest.match(
    /<(?:\w+:)?resource[^>]*(?:scormType|scormtype|adlcp:scormtype)=["']sco["'][^>]*href=["']([^"']+)["']/i
  ) ||
  manifest.match(
    /<(?:\w+:)?resource[^>]*href=["']([^"']+)["'][^>]*(?:scormType|scormtype|adlcp:scormtype)=["']sco["']/i
  );
const anyResource = manifest.match(/<(?:\w+:)?resource[^>]*href=["']([^"']+)["']/i);
const launchHref = (scoResource?.[1] || anyResource?.[1] || "").replace(
  /^\.?\//,
  ""
);
if (!launchHref) {
  console.error("Could not determine launch resource from manifest");
  process.exit(1);
}
const scoCount = (manifest.match(/<item\b/gi) || []).length;

// --- docs --------------------------------------------------------------------
const codeMatches = await db
  .collection("courses")
  .where("code", "==", courseCode)
  .get();
const existing = { empty: true, docs: [] };
for (const d of codeMatches.docs) {
  if (d.get("archived") === true) continue;
  existing.empty = false;
  existing.docs.push(d);
  break;
}
if (!existing.empty) {
  console.log(
    `Course ${courseCode} already exists (${existing.docs[0].id}) — linking the package to it instead of creating a duplicate.`
  );
}

const pkgRef = db.collection("scormPackages").doc();
const storagePath = `scorm/${pkgRef.id}/`;

// Extract
const entries = Object.values(zip.files).filter((e) => !e.dir);
for (const entry of entries) {
  const localPath = join(LOCAL_SCORM_DIR, storagePath, entry.name);
  await mkdir(dirname(localPath), { recursive: true });
  await writeFile(localPath, await entry.async("nodebuffer"));
}
console.log(`Extracted ${entries.length} files to scorm-content/${storagePath}`);

await pkgRef.set({
  courseId: "", // backfilled below once the course id is known
  fileName: sourceName,
  version: schemaVersion,
  title: titleMatch?.[1]?.trim() || sourceName,
  storagePath,
  launchPath: `${storagePath}${launchHref}`,
  itemCount: scoCount || entries.length,
  uploadedBy: "scripts/import-scorm.mjs",
  createdAt: FieldValue.serverTimestamp(),
});

let courseId;
if (!existing.empty) {
  courseId = existing.docs[0].id;
} else {
  const courseRef = await db.collection("courses").add({
    code: courseCode,
    title: "FAA Part 107 Remote Pilot Certification Preparation",
    description:
      "Self-paced preparation for the FAA Part 107 aeronautical knowledge exam. Covers regulations, airspace, weather, loading and performance, crew resource management, and operations — delivered as an interactive SCORM package.",
    format: "scorm",
    scormPackageId: pkgRef.id,
    priceCents: 14900,
    imageUrl: "/images/part107.jpg",
    published: true,
    passingScore: 80,
    maxAttempts: 3,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  courseId = courseRef.id;
  console.log(`Created course ${courseCode} (${courseId})`);
}

await pkgRef.update({ courseId });
await db.collection("courses").doc(courseId).update({
  scormPackageId: pkgRef.id,
  format: "scorm",
  updatedAt: FieldValue.serverTimestamp(),
});

console.log(`\nDone.`);
console.log(`  packageId : ${pkgRef.id}`);
console.log(`  version   : ${schemaVersion}`);
console.log(`  launchPath: ${storagePath}${launchHref}`);
console.log(`  course    : ${courseCode} (${courseId})`);
process.exit(0);
