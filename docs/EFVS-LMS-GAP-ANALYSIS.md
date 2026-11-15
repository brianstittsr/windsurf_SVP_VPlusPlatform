# EFVS LMS Gap Analysis

**Source of requirements:** `docs/SIGNED-TTS_EFVS_LMS_Proposal_With_Mutual_NDA (2).pdf` — Technology to Scale (TTS) / EFVS proposal, signed by David U. Ibarra, Founder & President, 2026-10-25.

**Scope analyzed:** Academy Phase 1 (initial LMS + AC1 Part 107 launch), plus the acceptance criteria and non-functional requirements the proposal commits to verify before production authorization. Phase 2/3 items are listed for architecture readiness only.

**Status legend:** ✅ Implemented · ⚠️ Partial · 🔴 Missing or broken · ❓ Infrastructure/ops item

---

## A. Branding & Course Delivery

| # | Requirement (proposal wording) | Status | Evidence / Gap |
|---|---|---|---|
| A1 | Fully EFVS-branded LMS at academy.efvertical.com; corporate site stays on GoDaddy | ⚠️ Partial | EFVS branding in place (logo, navy `#071628` / gold `#d3ac63` palette, `font-display` headings). **Gap:** DNS/subdomain deployment and Academy↔corporate-site links — infra task, not yet done. |
| A2 | Unlimited student accounts and courses | ✅ | Firestore-backed; no hard caps. Fair-use terms are a service-terms doc item. |
| A3 | SCORM 1.2 and SCORM 2004 compatibility | ✅ | `app/api/scorm/upload` detects `2004` vs `1.2` from manifest; `scormPackages`/`scormRuntime` collections; authenticated content/token/commit routes. **Verify:** joint UAT against the real AC1 package (launch, resume, completion, scoring, repeat sessions). |
| A4 | Video instruction, presentations, PDFs, interactive materials | ✅ | 10 lesson content types: text, video, quiz, assignment, download, live, scorm, gptLesson, studentInterview, interactive. |
| A5 | Self-paced courses, progress tracking, resume | ✅ | `lessonProgress` docs per student+lesson with `progressSeconds` and `isCompleted`; per-lesson resume. |
| A6 | Student dashboards: enrollment, progress, completion | ✅ | `/portal/my-courses` (stats, tabs, cards), course player with per-module completion. |
| A7 | Mobile-friendly access, secure student accounts | ✅ | Responsive Tailwind UI; Firebase Auth; httpOnly `__session` middleware gate on `/portal/**`. |
| A8 | Course content management so EFVS can update FAA materials | ✅ | Ported 3-level admin builder (`/portal/admin/courses/[id]/content`): module/lesson CRUD, reorder, 10 content types, image picker, AI tools. |

## B. Assessment & Completion

| # | Requirement | Status | Evidence / Gap |
|---|---|---|---|
| B1 | Module quizzes, knowledge checks, automated grading | 🔴 **Broken** | Quiz lessons exist (11 module quizzes + final exam in AC1N) and scoring is server-side — **but** `app/api/lms/quiz` POST and `app/api/lms/progress` read `enrollment.userId` while enrollment docs store `studentId`. Owner submissions → 403. Attempt docs also written with legacy `odUserId` field. Learner cannot currently complete a course. |
| B2 | Randomized examinations | 🔴 Missing | `GET /api/lms/quiz` returns questions in source order; no shuffle, no question pool. Legacy `questionBanks`/`examAttempts` collections exist but are unused by the new quiz flow. Final exam is a fixed 60-question set (pre-sampled at seed). |
| B3 | Configurable passing scores | ✅ | `Passing Score: NN%` per quiz in markdown; `course.passingScore` field. |
| B4 | Configurable exam attempts | 🔴 Missing | `course.maxAttempts` field exists on the AC1N doc; nothing reads or enforces it. |
| B5 | EFVS-branded completion certificates, unique IDs, downloadable/printable | ⚠️ Partial — **two pipelines** | (1) `lib/lms-certificates.ts::tryIssueCertificate` → `EFVS-YYYY-NNNNNN` + PDF to Firebase Storage, but gates on legacy `enrollment.status` — incompatible with ported enrollments. (2) `lib/lms-server.ts::issueCertificateIfComplete` → `CQ-…` numbers, `/certificate/[id]` printable page (EFVS-branded, signed David Ibarra). **Gap:** consolidate to one issuer + one number format. |
| B6 | Training records, exam results, downloadable reports | ⚠️ Partial | `/portal/reports` learner CSV+PDF export; `/portal/my-courses/[courseId]/report` print report. **Gap:** no attempt history surfaced to learners; no admin-level record export. |

## C. Enrollment & Administration

| # | Requirement | Status | Evidence / Gap |
|---|---|---|---|
| C1 | Online registration, enrollment, payment processing | 🔴 **Broken path** | Stripe checkout + webhook exist, but `app/api/stripe/webhook/route.ts` writes **legacy-shape** enrollments (`status`, `progressPercent`) while learner pages/APIs read the **ported shape** (`completedAt`, `progressPercentage`, `certificateId`). Paid enrollments won't display or track correctly. Dev free-checkout writes ported shape. |
| C2 | Promotional pricing and military veteran discounts | ✅ | `admin/discounts` CRUD incl. `militaryOnly` flag → checkout promo field → `app/api/stripe/checkout` validates percent/expiry/redemption cap. |
| C3 | Administrator and instructor dashboards | ⚠️ Partial | Admin pages: courses, content builder, enrollments, forms, users, payments, discounts, registrations, scorm, products. `instructor` role exists in schema; no instructor-scoped dashboard (grading page is a stub). |
| C4 | Automated enrollment confirmations and completion notifications | 🔴 Missing | `lib/email.ts` (MS Graph) exists and is used for leads/registration only. No enrollment confirmation email, no certificate/completion email. In-app notifications feed exists. |
| C5 | Form management: registration, enrollment, contact capture, custom forms | ✅ | `registrationForms` collection, admin/forms builder, `/api/registration/[slug]/submit`, review workflow, stored submissions. |
| C6 | Role permissions and audit logging | ⚠️ Partial | Roles `admin`/`instructor`/`student`; Firestore rules; `activity-logger` exists (client-side writes). **Gap:** server-side audit coverage of admin mutations is unverified/sparse. |

## D. Reporting, Monitoring, Non-Functional

| # | Requirement | Status | Evidence / Gap |
|---|---|---|---|
| D1 | Student performance dashboards | ✅ | Progress bar, per-lesson completion, quiz scores (once B1 fixed). |
| D2 | Class-level analytics, course effectiveness, engagement metrics | 🔴 Missing | No admin aggregates: completion rate, score distribution, time-on-task, drop-off. |
| D3 | CSV and PDF report exports | ⚠️ Partial | Learner `/portal/reports` only. Admin exports absent. |
| D4 | Current learner activity / status monitoring view | 🔴 Missing | No admin "current activity" view; per-entity activity feed exists. |
| D5 | 500+ concurrent users; <3s page loads; <1s API | ❓ Infra | Needs workload definition + load test (k6). No measurement yet. |
| D6 | 99.9% uptime SLA, automatic failover, daily backups | ❓ Infra | Firebase/GCP managed infra covers availability; needs scheduled Firestore export + documented restore test + written SLA/exclusions. |
| D7 | TLS, role-based access, pen testing, SOC 2 Type II | ⚠️ Partial | TLS ✅; RBAC via roles + Firestore rules ✅; SOC 2 = collect GCP/Firebase attestation docs; pen-test cadence = ops item. |
| D8 | Export course content and student records (portability) | ⚠️ Partial | `admin/courses/import` exists. No export of course tree/enrollments/progress/certs. |

## E. Critical Cross-Cutting Defects

Root cause for most of 🔴 above — fix these first:

1. **Identity bug:** ported API routes read `enrollment.userId`; enrollment docs store `studentId`. Every learner-side progress/quiz write fails. `odUserId` still written on quiz attempts.
2. **Dual data models:** legacy `lib/lms.ts` + `lib/schema.ts` (`published`, `priceCents`, `status`, `progressPercent`) vs ported `lib/firebase-lms.ts` + `lib/lms-server.ts` (`isPublished`, `priceInCents`, `completedAt`, `progressPercentage`). Writers (Stripe webhook) and readers (learner UI) disagree.
3. **Dual certificate pipelines** (B5) — two number formats, two completion gates, one incompatible with current enrollments.
4. **Dead route:** `/portal/learn/[enrollmentId]` legacy learner flow still routable.
5. **AC1N course doc** carries legacy field names; admin builder expects ported fields — edits split into a second field set. Missing `slug`, `isPublished`, `priceInCents`, `difficultyLevel`, `instructorName`, `isFree`, `enrollmentCount`, `learningOutcomes`, `tags`.
6. **Seeded content still contains SCORM presenter/storyboard cues** in many M02–M11 text lessons — must be cleaned before learner exposure.

## F. Phase 2/3 Roadmap (architecture readiness — not launch scope)

| Capability | Current footing |
|---|---|
| Certified Pilot Portal (verified FAA cert → dedicated portal) | Role model + `firebaseUid`/teamMembers identity support it; needs cert-verification entity + role flag. |
| Organization/B2B accounts | `organizationId` already on `EnrollmentDoc`. |
| Prerequisites, stackable certificates, learning paths | `learning_paths` collection constant + badges exist; no implementation. |
| Digital credential verification | Public `/credentials/[credentialId]` page already live. |
| AI-assisted learning | gptLesson + studentInterview players, guardian consent, safety incidents — already ported (ahead of proposal). |
| Competency/skills verification, instructor-led/hybrid, simulation integration | Not started; roadmap only. |

## Acceptance-criteria coverage (proposal p.13)

| Proposal acceptance item | Readiness |
|---|---|
| Academy subdomain + branding + GoDaddy links | Needs deploy (A1) |
| Forms/admin: registrations stored, dashboards, permissions, notifications | Mostly done; email notifications gap (C4) |
| Course & assessments: SCORM 1.2+2004, launch/resume, progress/grades, randomized exams, passing scores, attempts | SCORM ✅; native flow blocked by B1; randomization/attempts gaps (B2/B4) |
| Payments & promotions: confirmations with existing payment arrangements, promo + veteran discounts | Discounts ✅; **paid enrollment broken (C1)**; confirmation emails missing (C4) |
| Certificates & reports: unique IDs, dashboards, CSV/PDF + course/record exports | Cert page ✅; pipeline consolidation needed; admin exports missing (B5/B6/D3) |
| Technical readiness: performance, uptime/backups, security evidence, mobile | Mobile ✅; rest is Phase 4 ops work (D5–D7) |
| Deployment & handover: blocking defects resolved, docs, written acceptance | Pending all above |
