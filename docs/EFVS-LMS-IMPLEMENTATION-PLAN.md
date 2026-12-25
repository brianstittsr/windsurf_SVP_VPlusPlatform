# EFVS LMS Implementation Plan

**Companion to:** `docs/EFVS-LMS-GAP-ANALYSIS.md` (requirement IDs referenced throughout).
**Goal:** satisfy every Phase-1 acceptance criterion in the signed TTS/EFVS proposal.

**Confirmed decisions:**
- Canonical data model = **ported LMS schema**: `enrollment.completedAt` / `progressPercentage` / `certificateId`; `course.isPublished` / `priceInCents` / `slug` / `difficultyLevel`.
- Firebase Storage **is** permitted for generated certificate PDFs (single exception to the Firestore-only rule).
- SCORM support stays for future course imports; AC1N remains native lessons.

---

## Phase 1 — Critical learner-path fixes (P0)

> Without these, no learner can progress, pass a quiz, enroll via payment, or earn a certificate.

| # | Task | Files | Closes |
|---|---|---|---|
| 1.1 | Fix identity bug: read `enrollment.studentId` (not `userId`); stop writing `odUserId`; store `studentId` on attempts | `app/api/lms/progress/route.ts`, `app/api/lms/quiz/route.ts` | B1, E1 |
| 1.2 | Stripe webhook + dev checkout write ported-shape enrollments (`completedAt`, `progressPercentage`, `certificateId`, `certificateIssuedAt`, keep `studentId`, `firebaseUid`, `orderId`) | `app/api/stripe/webhook/route.ts`, `app/api/dev/test-checkout/route.ts` | C1, E2 |
| 1.3 | One-time migration of existing Firestore enrollment docs → ported shape | `scripts/migrate-enrollments-v2.mjs` | C1 |
| 1.4 | Normalize AC1N course doc to ported fields; make catalog/checkout read canonical fields | Firestore write (script or admin edit), `lib/lms.ts`, `app/(portal)/portal/courses/page.tsx`, `app/(marketing)/pricing/page.tsx` | E5 |
| 1.5 | Consolidate on ONE certificate issuer: `tryIssueCertificate` (EFVS-numbered, PDF→Storage) reads ported-shape enrollments and ported `lessonProgress`/`courseLessons` for completion; `issueCertificateIfComplete` delegates to it or is removed. Dedupe on `enrollment.certificateId`. | `lib/lms-certificates.ts`, `lib/lms-server.ts`, `app/api/lms/certificate/route.ts` | B5, E3 |
| 1.6 | Redirect `/portal/learn/[enrollmentId]` → `/portal/my-courses/[courseId]` | `app/(portal)/portal/learn/[enrollmentId]/page.tsx` | E4 |
| 1.7 | Update `scripts/seed-ac1-v2.mjs` to canonical course fields so reseeding doesn't regress | `scripts/seed-ac1-v2.mjs` | E5 |

**Acceptance:** dev test-checkout → enrollment renders in My Courses → lesson completes → quiz passes → EFVS-numbered cert issued (PDF in Storage, `/certificate/[id]` renders) → progress/report pages correct.

## Phase 2 — Assessment & notifications

| # | Task | Closes |
|---|---|---|
| 2.1 | Enforce attempt limits: `course.maxAttempts` (per-quiz override) in quiz POST; surface attempts used/remaining in GET | B4 |
| 2.2 | Randomized exams: `randomize` + `questionCount` markers in quiz markdown (or `questionBankId` pool); server-side shuffle per attempt; served questions persisted on the attempt doc | B2 |
| 2.3 | Enrollment confirmation email via `lib/email.ts` — fire on enrollment creation (webhook, free checkout, admin enroll); template wording pending EFVS approval | C4 |
| 2.4 | Certificate/completion email on issue — cert number, `/certificate/[id]` link, optional PDF attachment | C4, B5 |
| 2.5 | Learner attempt history on course player/report page | B6 |

## Phase 3 — Admin reporting, monitoring, exports, audit

| # | Task | Closes |
|---|---|---|
| 3.1 | Admin analytics dashboard: enrollments, completion rate, score distribution, time-on-task, drop-off per course/module | D2 |
| 3.2 | Admin activity-monitoring view (recent progress/attempts feed) | D4 |
| 3.3 | Admin CSV exports: enrollments, progress, attempts, certificates per course | D3, B6 |
| 3.4 | Portability export endpoint: course tree + enrollments + progress + certs as JSON/CSV | D8 |
| 3.5 | Server-side audit logging (Admin SDK) for admin mutations: course/module/lesson CRUD, enrollments, discounts, certificates | C6 |

## Phase 4 — Infrastructure, compliance, UAT

| # | Task | Closes |
|---|---|---|
| 4.1 | Deploy to academy.efvertical.com; DNS; Academy↔GoDaddy links | A1 |
| 4.2 | Daily Firestore scheduled export + documented restore test + retention doc | D6 |
| 4.3 | Security/ops pack: TLS confirmation, GCP/Firebase SOC 2 evidence, backup/restore doc, support contacts, escalation, SLA terms | D6, D7 |
| 4.4 | Dependency-free Node fetch load runner vs agreed 500-concurrent HTTP profile; record per-endpoint p95 and separate browser measurements | D5 |
| 4.5 | Clean SCORM presenter/storyboard cues from AC1N M02–M11 text lessons | E6 |
| 4.6 | UAT vs proposal acceptance table: student/instructor/admin accounts, SCORM 1.2+2004 packages, payment + promo/veteran flows, cert + report exports, mobile check | all |

### Phase 4 delivery status — 2026-12-09

- Operations runbook: `docs/EFVS-LMS-OPERATIONS.md` covers provider/backup distinctions, coverage/retention/IAM, isolated restore and evidence, proposed recovery/support targets, uptime/failover verification, safeguards, scoped export limits and offboarding. Values requiring agreement remain explicitly unapproved.
- UAT: `docs/EFVS-LMS-UAT.md` maps every acceptance category and Delivery Package item into role-specific steps, expected results, evidence, defects/retests, exceptions and separate written acceptance/production authorization. No UAT execution is claimed.
- Load runner: `scripts/load-test.mjs` measures full HTTP bodies with per-endpoint percentiles, timeouts, redirect/error detection, configurable workers and bounded requests. Public/read-only partial coverage is default; remote runs and disposable progress POSTs require opt-in. Strict full-profile mode validates required fixtures/concurrency; it does not prove browser performance or distinct concurrent users. Tests use local mock servers only.
- Content sweep: the previous clean-content claim was incorrect. On 2026-12-09, reviewed 12 source modules/150 questions and all 120 live AC1N lessons. Removed the exact repeated production-direction paragraph from 70 live text lessons using scoped transactions; 70 audit records preserve removed line positions and before/after hashes. Seed normalization now excludes those 70 source paragraphs without altering the archived SCORM package. No lesson IDs, enrollments, progress or certificates were changed. Legitimate chart terrain/elevation cues were retained.
- Repeat the **read-only** content check with `node scripts/seed-ac1-v2.mjs --audit-content`. It is project-guarded and exits 2 on candidates needing review. `--clean-content` is the separately authorized scoped patch mode, not a reseed. **Do not run the script without a flag to sweep content**: its original default mode wipes/rebuilds collections and requires separate destructive-action approval.
- Outstanding operational actions remain: DNS/hosting, daily backup enablement and real restoration/failover evidence, approved support/service terms and provider substitution, production email configuration, staging load/browser runs, joint final-package UAT, handover and EFVS written acceptance plus separate production authorization. Documentation completion is not a launch sign-off and does not supersede unresolved security/code audit findings.

## Phase 5 — Roadmap readiness (Phase 2/3 architecture, no build yet)

- Certified Pilot Portal: verified-FAA-cert entity + role gate; recurrent training; qualifications.
- Org accounts: `organizationId` field already present; needs org admin surface.
- Learning paths/prerequisites/stackable certs; instructor-led/hybrid; competency verification; simulation integration.

## Risks & sequencing rules

1. **Migrate data before flipping readers** — legacy enrollments in prod mean readers must tolerate both shapes until migration runs, or run migration + deploy together.
2. **Certificate dedupe** — gate solely on `enrollment.certificateId` to prevent double-issue during the transition.
3. **Seed parity** — update `seed-ac1-v2.mjs` in the same commit as the course-doc normalization (step 1.7), or a reseed reintroduces the legacy field set.
4. **SCORM lesson type** — verify the real AC1 package still launches/resumes through the SCORM player during UAT even though AC1N is native (proposal requires both versions validated).
