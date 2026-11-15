# EFVS UAS Training Academy — User Acceptance Test Checklist

Maps the Technical Acceptance Criteria of the signed TTS proposal to
executable tests. Execute with representative **student**, **instructor**,
and **administrator** accounts on the staging/production candidate.
Record `Pass`, `Fail`, or `Exception` (explicitly accepted in writing).

Date: __________  Tester: __________  Build: __________

| # | Criterion | Steps / Expected | Result |
|---|-----------|------------------|--------|
| **Branding & Access** ||||
| 1 | Academy subdomain secure | Open `https://academy.efvertical.com` — valid TLS, no cert warnings, redirects to HTTPS | ☐ |
| 2 | EFVS branding | Logo, navy/gold palette, "EFVS UAS Training Academy" throughout learner + admin UI and emails | ☐ |
| 3 | Corporate site link | Academy nav/footer links to GoDaddy-hosted EFVS site open correctly; corporate site unaffected | ☐ |
| 4 | Mobile access | Complete a lesson + quiz on a phone viewport; nav, radio inputs, buttons usable | ☐ |
| **Registration & Enrollment** ||||
| 5 | Student registration | Sign up → profile created in `teamMembers` (role `student`) → lands on portal | ☐ |
| 6 | Contact/intake capture | Registration/intake form stores submission; admin views + exports it under Forms/Registrations | ☐ |
| 7 | Free enrollment | Enroll in a $0 course → enrollment doc with `studentId`, `progressPercentage: 0`; confirmation email received | ☐ |
| 8 | Paid enrollment | Stripe Checkout for AC1 → webhook fulfills order → enrollment active → confirmation email | ☐ |
| 9 | Payment confirmation | Invoice + payment records written (`invoices`, `payments`); success page + email correct | ☐ |
| 10 | Promotional pricing | Apply promo code/discount at checkout → discount reflected in order + Stripe total | ☐ |
| 11 | Military/veteran discount | Eligible account applies veteran discount → correct price, redemption recorded | ☐ |
| **Course Delivery** ||||
| 12 | Course → module → lesson | AC1N shows 12 modules / 120 lessons; sequential navigation works | ☐ |
| 13 | SCORM 1.2 launch | Launch a SCORM 1.2 package → initializes, suspend data saved | ☐ |
| 14 | SCORM 2004 launch | Launch a SCORM 2004 package → initializes, cmi data saved | ☐ |
| 15 | Resume behavior | Exit mid-SCORM lesson, re-launch → resumes at last location/score | ☐ |
| 16 | Score/completion reporting | Finish SCORM → score + completion status recorded to learner record and shown on dashboard | ☐ |
| **Quizzes & Exams** ||||
| 17 | Native quiz | Take a module quiz → answers scored server-side; result + review shown | ☐ |
| 18 | Randomized exam | Open the final exam twice (or two accounts) → question order differs | ☐ |
| 19 | Passing score | Score below `Passing Score` → lesson NOT marked complete; at/above → complete | ☐ |
| 20 | Attempt limits | Exhaust `Max Attempts` → further submissions rejected (429) + UI shows exhaustion message | ☐ |
| 21 | Automated grading + feedback | Score, pass/fail, per-question review + explanations returned immediately | ☐ |
| **Progress & Certificates** ||||
| 22 | Progress tracking | Complete lessons → progress bar/enrollment `progressPercentage` updates; time on task recorded (`progressSeconds`) | ☐ |
| 23 | Certificate issuance | Finish course → certificate issued with unique `EFVS-…` number; appears in My Certificates | ☐ |
| 24 | Certificate page | `/certificate/{id}` shows learner name, course, date, cert number, David Ibarra signature, EFVS branding; printable via Print/Save-PDF | ☐ |
| 25 | Certificate email | Notification email with certificate link received on completion | ☐ |
| 26 | FAA disclaimer | Certificate states it documents EFVS training completion — not an FAA certificate | ☐ |
| **Dashboards & Reports** ||||
| 27 | Student dashboard | My Courses shows per-course progress; `/portal/reports` shows learner performance + printable PDF | ☐ |
| 28 | Admin/instructor dashboard | `/portal/admin/reports` KPIs match known test data (enrollments, completions, avg score, certs) | ☐ |
| 29 | Class-level analytics | Per-course table correct vs. seeded/test data | ☐ |
| 30 | Activity view | "Current learner activity" feed shows recent enrollments, quiz attempts, completions | ☐ |
| 31 | CSV exports | All 7 export buttons download valid CSVs with correct columns/rows | ☐ |
| 32 | PDF export | Print/Save-as-PDF on reports page renders full branded report | ☐ |
| 33 | Course content export | "Export content" JSON contains course + 12 modules + 120 lessons | ☐ |
| **Security & Permissions** ||||
| 34 | Learner isolation | Student A cannot read/write Student B's enrollment, progress, quiz attempts (API + rules) | ☐ |
| 35 | Role enforcement | Student cannot reach `/portal/admin/*` or admin APIs (403); instructor cannot export audit log | ☐ |
| 36 | Session handling | `__session` expires → portal redirects to sign-in; sign-out clears cookie | ☐ |
| 37 | Audit logging | Admin actions (course edits, enrollment changes, discounts) appear in `auditLogs` + audit CSV | ☐ |
| **Operations** ||||
| 38 | Load test | `scripts/load-test.mjs` vs staging: p95 < 1 s API, < 3 s page loads at agreed profile — record results below | ☐ |
| 39 | Daily backup enabled | Backup schedule exists; first run verified | ☐ |
| 40 | Restoration test | Performed + recorded in `EFVS-LMS-OPERATIONS.md` §2 | ☐ |
| 41 | Uptime monitoring | Checks configured; alerting contacts correct | ☐ |
| 42 | Security evidence | TLS scan clean; pen-test findings remediated/accepted; SOC 2 evidence reviewed or claim excluded | ☐ |

## Sign-off

Blocking defects resolved or explicitly accepted: ☐

Written acceptance of the Academy: ____________________ Date: ________

Separate production authorization: ____________________ Date: ________

### Load test results

| Run | Concurrency | Duration | p50 | p95 | p99 | Errors | Verdict |
|-----|-------------|----------|-----|-----|-----|--------|---------|
|     |             |          |     |     |     |        |         |
