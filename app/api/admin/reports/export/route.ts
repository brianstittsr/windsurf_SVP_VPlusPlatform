import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { lmsApiError, requireLmsStaff } from "@/lib/lms-api-auth";
import { COLLECTIONS } from "@/lib/schema";
import { LMS_COLLECTIONS } from "@/lib/firebase-lms";

const QUIZ_ATTEMPTS = "lms_quiz_attempts";

/** Serialize Firestore Timestamp-like values to ISO strings. */
function toIso(value: unknown): string {
  if (!value) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object" && value !== null) {
    const v = value as { toDate?: () => Date; _seconds?: number };
    if (typeof v.toDate === "function") return v.toDate().toISOString();
    if (typeof v._seconds === "number") return new Date(v._seconds * 1000).toISOString();
  }
  return String(value);
}

function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const s = /^[\s]*[=+@-]|^[\t\r\n]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(csvCell).join(",")];
  for (const row of rows) lines.push(row.map(csvCell).join(","));
  return lines.join("\n") + "\n";
}

function csvResponse(filename: string, csv: string): NextResponse {
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

type MemberInfo = { name: string; email: string };

/** Build studentId → {name,email} lookup from teamMembers. */
async function memberIndex(): Promise<Map<string, MemberInfo>> {
  const snap = await adminDb!.collection(COLLECTIONS.TEAM_MEMBERS).limit(2000).get();
  const map = new Map<string, MemberInfo>();
  for (const doc of snap.docs) {
    const d = doc.data();
    map.set(doc.id, {
      name: [d.firstName, d.lastName].filter(Boolean).join(" "),
      email: d.emailPrimary || d.email || "",
    });
  }
  return map;
}

/** Build courseId → title lookup. */
async function courseIndex(): Promise<Map<string, string>> {
  const snap = await adminDb!.collection(COLLECTIONS.COURSES).limit(500).get();
  const map = new Map<string, string>();
  for (const doc of snap.docs) map.set(doc.id, doc.get("title") || "");
  return map;
}

const dateStamp = () => new Date().toISOString().slice(0, 10);

/**
 * GET /api/admin/reports/export?type=<enrollments|progress|assessments|
 * certificates|students|audit|course[&courseId=]>
 * Staff-gated operational exports per the TTS proposal: enrollment info,
 * progress, assessment results, certificate records, training history,
 * and full course-content portability (JSON).
 */
export async function GET(req: NextRequest) {
  try {
    const actor = await requireLmsStaff(req);
    if (!adminDb) return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
    const type = req.nextUrl.searchParams.get("type") || "";
    const members = await memberIndex();

    switch (type) {
      case "enrollments":
      case "training-history": {
        const courses = await courseIndex();
        const snap = await adminDb.collection(COLLECTIONS.ENROLLMENTS).limit(5000).get();
        const rows = snap.docs.map((doc) => {
          const d = doc.data();
          const m = members.get(d.studentId) || { name: "", email: "" };
          return [
            doc.id,
            d.studentId,
            m.name,
            m.email,
            d.courseId,
            courses.get(d.courseId) || "",
            toIso(d.enrolledAt),
            d.progressPercentage ?? d.progressPercent ?? 0,
            d.status || (d.completedAt ? "completed" : "active"),
            toIso(d.completedAt),
            d.certificateId || "",
            toIso(d.lastAccessedAt),
          ];
        });
        return csvResponse(`efvs-${type}-${dateStamp()}.csv`, toCsv(
          ["enrollmentId", "studentId", "studentName", "studentEmail", "courseId", "courseTitle", "enrolledAt", "progressPercent", "status", "completedAt", "certificateId", "lastAccessedAt"],
          rows
        ));
      }

      case "progress": {
        const snap = await adminDb.collection(LMS_COLLECTIONS.LESSON_PROGRESS).limit(10000).get();
        const rows = snap.docs.map((doc) => {
          const d = doc.data();
          const m = members.get(d.studentId) || { name: "", email: "" };
          return [
            doc.id, d.studentId, m.name, m.email, d.courseId, d.lessonId,
            d.enrollmentId || "", d.isCompleted === true, toIso(d.startedAt),
            toIso(d.completedAt), d.progressSeconds ?? 0,
          ];
        });
        return csvResponse(`efvs-progress-${dateStamp()}.csv`, toCsv(
          ["progressId", "studentId", "studentName", "studentEmail", "courseId", "lessonId", "enrollmentId", "isCompleted", "startedAt", "completedAt", "timeSpentSeconds"],
          rows
        ));
      }

      case "assessments": {
        const courses = await courseIndex();
        const snap = await adminDb.collection(QUIZ_ATTEMPTS).limit(10000).get();
        const rows = snap.docs.map((doc) => {
          const d = doc.data();
          const m = members.get(d.studentId) || { name: "", email: "" };
          return [
            doc.id, d.studentId, m.name, m.email, d.courseId, courses.get(d.courseId) || "",
            d.lessonId, d.attemptNumber ?? "", d.score ?? "", d.passed === true,
            d.passingScore ?? "", d.seed || "", toIso(d.completedAt || d.createdAt || d.attemptedAt),
          ];
        });
        return csvResponse(`efvs-assessments-${dateStamp()}.csv`, toCsv(
          ["attemptId", "studentId", "studentName", "studentEmail", "courseId", "courseTitle", "lessonId", "attemptNumber", "scorePercent", "passed", "passingScore", "seed", "attemptedAt"],
          rows
        ));
      }

      case "certificates": {
        const snap = await adminDb.collection(COLLECTIONS.CERTIFICATES).limit(5000).get();
        const rows = snap.docs.map((doc) => {
          const d = doc.data();
          return [
            doc.id, d.certificateNumber || "", d.studentId || "",
            d.studentName || d.recipientName || "",
            d.courseId || "", d.courseTitle || d.title || "",
            toIso(d.issuedAt), d.enrollmentId || "", d.publicCredentialId || "",
          ];
        });
        return csvResponse(`efvs-certificates-${dateStamp()}.csv`, toCsv(
          ["certificateId", "certificateNumber", "studentId", "studentName", "courseId", "courseTitle", "issuedAt", "enrollmentId", "publicCredentialId"],
          rows
        ));
      }

      case "students": {
        const snap = await adminDb.collection(COLLECTIONS.TEAM_MEMBERS).limit(5000).get();
        const rows = snap.docs
          .filter((doc) => ["student", "instructor", "admin"].includes(doc.get("role")))
          .map((doc) => {
            const d = doc.data();
            return [
              doc.id, d.firstName || "", d.lastName || "",
              d.emailPrimary || d.email || "", d.role || "",
              toIso(d.createdAt), d.firebaseUid || "",
            ];
          });
        return csvResponse(`efvs-students-${dateStamp()}.csv`, toCsv(
          ["studentId", "firstName", "lastName", "email", "role", "createdAt", "firebaseUid"],
          rows
        ));
      }

      case "audit": {
        if (actor.role !== "admin") {
          return NextResponse.json({ error: "Administrator access required for audit export" }, { status: 403 });
        }
        const snap = await adminDb.collection(COLLECTIONS.AUDIT_LOGS)
          .orderBy("createdAt", "desc").limit(5000).get();
        const rows = snap.docs.map((doc) => {
          const d = doc.data();
          return [
            doc.id, toIso(d.createdAt), d.actorId || "", d.actorEmail || "",
            d.action || "", d.entityType || "", d.entityId || "",
            JSON.stringify(d.metadata || {}),
          ];
        });
        return csvResponse(`efvs-audit-${dateStamp()}.csv`, toCsv(
          ["logId", "createdAt", "actorId", "actorEmail", "action", "entityType", "entityId", "metadata"],
          rows
        ));
      }

      case "course": {
        // Full course-content portability export (JSON) — course + modules + lessons.
        const courseId = req.nextUrl.searchParams.get("courseId") || "";
        if (!courseId) return NextResponse.json({ error: "courseId is required" }, { status: 400 });
        const courseSnap = await adminDb.collection(COLLECTIONS.COURSES).doc(courseId).get();
        if (!courseSnap.exists) return NextResponse.json({ error: "Course not found" }, { status: 404 });
        const [modulesSnap, lessonsSnap] = await Promise.all([
          adminDb.collection(LMS_COLLECTIONS.COURSE_MODULES).where("courseId", "==", courseId).get(),
          adminDb.collection(LMS_COLLECTIONS.LESSONS).where("courseId", "==", courseId).get(),
        ]);
        const payload = {
          exportedAt: new Date().toISOString(),
          exportedBy: actor.email,
          course: { ...courseSnap.data(), id: courseSnap.id },
          modules: modulesSnap.docs.map((doc) => ({ ...doc.data(), id: doc.id })),
          lessons: lessonsSnap.docs.map((doc) => ({ ...doc.data(), id: doc.id })),
        };
        return new NextResponse(JSON.stringify(payload, null, 2), {
          headers: {
            "Content-Type": "application/json",
            "Content-Disposition": `attachment; filename="efvs-course-${courseId}-${dateStamp()}.json"`,
          },
        });
      }

      default:
        return NextResponse.json(
          { error: "type must be one of: enrollments, training-history, progress, assessments, certificates, students, audit, course" },
          { status: 400 }
        );
    }
  } catch (error) {
    return lmsApiError(error);
  }
}
