import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Award, ShieldCheck } from "lucide-react";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { COLLECTIONS } from "@/lib/schema";
import { Button } from "@/components/ui/button";
import { PrintCertificateButton } from "./print-button";

export const dynamic = "force-dynamic";

interface CertificateRecord {
  // LMS shape (issueCertificateIfComplete)
  recipientName?: string;
  title?: string;
  verificationUrl?: string;
  // EFVS shape (CertificateDoc)
  studentName?: string;
  courseTitle?: string;
  courseCode?: string;
  badgeTitle?: string;
  firebaseUid?: string;
  revokedAt?: { toDate?: () => Date } | null;
  // shared
  studentId?: string;
  courseId?: string;
  certificateNumber?: string;
  issuedAt?: { toDate?: () => Date };
}

const SIGNATORY_NAME = "David Ibarra";
const SIGNATORY_TITLE = "Founder, Eagle Flight Vertical Solutions";

export default async function CertificatePage({
  params,
}: {
  params: Promise<{ certificateId: string }>;
}) {
  const { certificateId } = await params;
  if (!adminDb || !adminAuth) notFound();

  // Session gate: the __session cookie holds the Firebase ID token.
  const cookieStore = await cookies();
  const token = cookieStore.get("__session")?.value;
  let uid: string | null = null;
  if (token) {
    try {
      uid = (await adminAuth.verifyIdToken(token)).uid;
    } catch {
      uid = null;
    }
  }
  if (!uid) {
    redirect(`/sign-in?next=${encodeURIComponent(`/certificate/${certificateId}`)}`);
  }

  const snap = await adminDb.collection(COLLECTIONS.CERTIFICATES).doc(certificateId).get();
  if (!snap.exists) notFound();
  const record = snap.data() as CertificateRecord;

  // Authorize: cert owner (by teamMembers id or firebaseUid) or staff.
  const memberSnap = await adminDb
    .collection(COLLECTIONS.TEAM_MEMBERS)
    .where("firebaseUid", "==", uid)
    .limit(1)
    .get();
  const member = memberSnap.empty ? null : ({ id: memberSnap.docs[0].id, ...memberSnap.docs[0].data() } as {
    id: string;
    role?: string;
    firstName?: string;
    lastName?: string;
  });
  const memberName = member
    ? [member.firstName, member.lastName].filter(Boolean).join(" ").trim()
    : "";
  const isStaff = member?.role === "admin" || member?.role === "superadmin";
  const isOwner =
    record.studentId === member?.id ||
    record.studentId === uid ||
    record.firebaseUid === uid;
  if (!isOwner && !isStaff) notFound();

  const recipientName = record.recipientName || record.studentName || memberName || "Learner";
  const courseTitle =
    record.courseTitle ||
    record.title?.replace(/\s*—\s*Certificate of Completion\s*$/, "") ||
    "Course";
  const issuedDate = record.issuedAt?.toDate?.().toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  const revoked = Boolean(record.revokedAt);

  return (
    <main className="min-h-screen bg-[#efede4] flex flex-col items-center justify-center p-6 print:bg-white print:p-0">
      <style>{`
        @page { size: landscape; margin: 0.4in; }
        @media print {
          body { background: #fff; }
          .certificate-sheet { width: 100% !important; box-shadow: none !important; }
        }
        .certificate-sheet { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
      `}</style>

      <div className="mb-6 flex flex-wrap items-center justify-center gap-3 print:hidden">
        <PrintCertificateButton />
        <Button variant="outline" asChild>
          <Link href="/portal/my-courses">Back to My Courses</Link>
        </Button>
      </div>

      {/* Certificate sheet (US Letter landscape) */}
      <div className="certificate-sheet w-[1056px] max-w-full bg-[#fdfdfb] shadow-2xl border-[10px] border-[#071628] p-3">
        <div className="h-full border-2 border-[#d3ac63] px-10 py-8 md:px-16 md:py-10 flex flex-col items-center text-center text-[#071628] relative">
          {/* Corner seal accents */}
          <div className="absolute top-4 left-4 h-8 w-8 border-t-2 border-l-2 border-[#d3ac63]" />
          <div className="absolute top-4 right-4 h-8 w-8 border-t-2 border-r-2 border-[#d3ac63]" />
          <div className="absolute bottom-4 left-4 h-8 w-8 border-b-2 border-l-2 border-[#d3ac63]" />
          <div className="absolute bottom-4 right-4 h-8 w-8 border-b-2 border-r-2 border-[#d3ac63]" />

          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/efvs-logo.png" alt="Eagle Flight Vertical Solutions" className="h-16 w-auto object-contain" />

          <p className="mt-4 text-xs tracking-[0.35em] text-[#1478ac] font-medium">
            EFVS UAS TRAINING ACADEMY
          </p>
          <h1 className="mt-2 font-display text-3xl md:text-4xl font-bold tracking-wide">
            CERTIFICATE OF COMPLETION
          </h1>
          <div className="mt-3 h-px w-40 bg-[#d3ac63]" />

          <p className="mt-6 text-sm text-[#5a6572]">This is to certify that</p>
          <p className="mt-2 font-display text-3xl md:text-4xl font-semibold text-[#1478ac]">
            {recipientName}
          </p>
          <div className="mt-2 h-px w-72 max-w-full bg-[#c9c4b4]" />

          <p className="mt-5 text-sm text-[#5a6572]">has successfully completed the course</p>
          <p className="mt-2 font-display text-xl md:text-2xl font-bold">
            {courseTitle}
          </p>
          {record.courseCode && (
            <p className="mt-1 text-xs tracking-widest text-[#5a6572]">{record.courseCode}</p>
          )}

          <div className="mt-auto pt-8 w-full flex items-end justify-between gap-8 text-left">
            <div className="text-center">
              <p className="font-display text-sm font-semibold border-t border-[#071628] pt-2 min-w-[180px]">
                {issuedDate || ""}
              </p>
              <p className="mt-1 text-[11px] uppercase tracking-wider text-[#5a6572]">Date of Completion</p>
            </div>

            <div className="flex flex-col items-center">
              <div className="rounded-full border-2 border-[#d3ac63] p-3">
                <Award className="h-8 w-8 text-[#d3ac63]" />
              </div>
              <p className="mt-2 text-[10px] uppercase tracking-widest text-[#5a6572]">EFVS Academy</p>
            </div>

            <div className="text-center">
              <p
                className="min-w-[220px] border-b border-[#071628] pb-1 text-2xl text-[#071628]"
                style={{ fontFamily: '"Brush Script MT", "Segoe Script", "Lucida Handwriting", cursive' }}
              >
                {SIGNATORY_NAME}
              </p>
              <p className="mt-1 font-display text-sm font-semibold">{SIGNATORY_NAME}</p>
              <p className="text-[11px] uppercase tracking-wider text-[#5a6572]">{SIGNATORY_TITLE}</p>
            </div>
          </div>

          {record.certificateNumber && (
            <p className="mt-5 text-[10px] tracking-wider text-[#8a8474]">
              Certificate No. {record.certificateNumber}
              {" · "}Verify at {`/certificate/${certificateId}`}
            </p>
          )}

          {revoked && (
            <p className="mt-3 flex items-center gap-1 rounded border border-red-300 bg-red-50 px-3 py-1 text-xs font-medium text-red-700">
              <ShieldCheck className="h-3 w-3" /> This credential has been revoked.
            </p>
          )}
        </div>
      </div>

      <p className="mt-4 max-w-2xl text-center text-[11px] text-[#6b7280] print:hidden">
        This certificate documents completion of EFVS training. It is not an FAA Remote Pilot
        Certificate and does not replace FAA certification.
      </p>
    </main>
  );
}
