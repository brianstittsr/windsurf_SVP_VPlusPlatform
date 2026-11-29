import { Timestamp } from "firebase/firestore";

/**
 * Firestore Timestamp (client or Admin SDK) -> JSON-safe {_seconds,_nanoseconds}.
 * Recurses plain objects and arrays so API routes can return raw Firestore docs.
 */
export function serializeFirestoreData<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (typeof value === "object") {
    const v = value as Record<string, unknown>;
    if (
      typeof v.seconds === "number" &&
      typeof v.nanoseconds === "number" &&
      typeof v.toDate === "function"
    ) {
      return { _seconds: v.seconds, _nanoseconds: v.nanoseconds } as T;
    }
    if (Array.isArray(value)) {
      return value.map(serializeFirestoreData) as T;
    }
    if (Object.getPrototypeOf(value) === Object.prototype) {
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v)) out[k] = serializeFirestoreData(val);
      return out as T;
    }
  }
  return value;
}

/**
 * Revives {_seconds,_nanoseconds} objects back into client SDK Timestamps so
 * .toDate()/.toMillis() keep working on the client.
 */
export function reviveFirestoreData<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (typeof value === "object") {
    const v = value as Record<string, unknown>;
    if (typeof v._seconds === "number" && typeof v._nanoseconds === "number") {
      return new Timestamp(v._seconds, v._nanoseconds) as T;
    }
    if (Array.isArray(value)) return value.map(reviveFirestoreData) as T;
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) out[k] = reviveFirestoreData(val);
    return out as T;
  }
  return value;
}
