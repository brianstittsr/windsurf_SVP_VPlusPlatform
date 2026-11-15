/**
 * Shared Firebase Admin bootstrap for repo scripts.
 *
 * Loads .env.local, normalizes the (possibly double-escaped) private key,
 * initializes firebase-admin once, and exposes Firestore/Auth handles.
 *
 * Usage:
 *   import { getDb, getAdminAuth } from "./lib/admin-init.mjs";
 *   const db = getDb();
 */

import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Parse .env.local into process.env (never prints values; does not overwrite). */
export function loadEnvLocal() {
  for (const line of readFileSync(resolve(ROOT, ".env.local"), "utf8").split(/\r?\n/)) {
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
}

const pick = (...names) => names.map((n) => process.env[n]).find(Boolean);

/** Initialize firebase-admin from .env.local credentials. Idempotent. */
export function initAdmin() {
  if (getApps().length > 0) return;
  loadEnvLocal();
  const projectId = pick("FIREBASE_PROJECT_ID", "FIREBASE_ADMIN_PROJECT_ID");
  const clientEmail = pick("FIREBASE_CLIENT_EMAIL", "FIREBASE_ADMIN_CLIENT_EMAIL");
  // .env files commonly store the PEM with literal \n sequences — sometimes
  // double-escaped — so unwrap both layers.
  const privateKey = pick("FIREBASE_PRIVATE_KEY", "FIREBASE_ADMIN_PRIVATE_KEY")
    ?.replace(/\\\\n/g, "\n")
    .replace(/\\n/g, "\n");
  if (projectId && clientEmail && privateKey) {
    initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
  } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    initializeApp();
  } else {
    console.error("Missing Firebase Admin credentials in .env.local");
    process.exit(1);
  }
}

export function getDb() {
  initAdmin();
  return getFirestore();
}

export function getAdminAuth() {
  initAdmin();
  return getAuth();
}
