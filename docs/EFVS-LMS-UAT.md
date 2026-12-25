# EFVS UAS Training Academy — User Acceptance Test Checklist

## Execution and evidence

Source: signed TTS/EFVS proposal, printed p. 3 (Phase 4 and Delivery Package), pp. 6–7 and 10 (operational/security/SCORM verification), and printed p. 13 (Acceptance and Authorization; PDF page 15 after inserted NDA).

**Status: NOT EXECUTED.** This checklist and passing local builds are not EFVS acceptance. Use a staging release candidate, authorized testers, synthetic student A/student B/instructor/admin accounts, disposable paid/free enrollments, and approved payment test arrangements. Do not charge real cards, reset real learner progress, perform destructive recovery, or run load tests without separate authorization. Jointly test the **actual final AC1 SCORM 2004 package**, not only native AC1N, plus a representative SCORM 1.2 package. Record package version/hash and EFVS-approved content, question banks, passing/attempt/completion rules, forms, discount eligibility, notifications and certificate template before testing.

| Test-run metadata | Value |
|---|---|
| Date, testers and EFVS/TTS reviewers | Pending |
| Release commit, deployment/environment and origin | Pending |
| Approved course/package IDs and package hashes | Pending |
| Student A/B, instructor and admin fixture references (no passwords/tokens) | Pending |
| Expected course inventory and known report totals | Pending; native AC1N baseline was 12 modules / 120 lessons; verify candidate |
| Browser/device/network matrix and workload/percentile agreement | Pending |

Each row starts `Not run`. Record **Pass**, **Fail**, or **Exception**, with an evidence/defect ID. An exception requires scope, impact, compensating controls, owner, due date and explicit EFVS written acceptance in the register below. Retest fixes against the recorded release. Do not infer pass from implementation claims.

## Technical acceptance matrix

### A. Academy subdomain, branding and navigation

| ID | Criterion / role | Steps | Expected result | Pass / Fail / Exception | Evidence / defect / retest |
|---|---|---|---|---|---|
| A1 | Secure Academy / all | Open Academy over HTTP then HTTPS; inspect certificate and host configuration. | HTTPS enforced, valid certificate and approved TLS policy; no mixed-content errors. | Not run | |
| A2 | Branding / all | Inspect sign-in, catalog, player, emails, reports and certificate against approved assets. | EFVS logo/name/palette and approved wording; no legacy branding. | Not run | |
| A3 | GoDaddy separation / all | Follow corporate-to-Academy and return links; verify corporate host/DNS. | Links work; existing corporate site remains on GoDaddy, unchanged except approved links. | Not run | |
| A4 | Mobile and accessibility / student | On agreed iOS/Android devices and small viewport, sign in, navigate lessons, answer quiz, resume and view report; use keyboard/focus. | Readable/reflowing interface, labelled controls, visible focus, usable touch targets; no blocked learning actions. | Not run | |

### B. Forms and administration

| ID | Criterion / role | Steps | Expected result | Pass / Fail / Exception | Evidence / defect / retest |
|---|---|---|---|---|---|
| B1 | Registration / student A | Submit valid registration; test required-field/error handling; sign out/in. | Correct profile/role and intake association; errors explained; no privileged self-assignment. | Not run | |
| B2 | Forms / admin, instructor | Submit approved registration/contact/intake forms; locate stored submissions and uploaded documents; review approved-role visibility/export. | Values/documents retained correctly; only approved roles see PII; documented review workflow works. | Not run | |
| B3 | Free enrollment / student | Enroll once and repeat request in a disposable free course. | One usable enrollment, correct team-member `studentId` and `firebaseUid`, active access and zero fresh progress; confirmation delivered. | Not run | |
| B4 | Dashboards / instructor, admin | Open approved dashboards with known enrollments/completions/attempts; compare source fixture totals. | Authorized functions and totals correct; instructor limits match approved matrix; no placeholders accepted as working features. | Not run | |
| B5 | Permissions / student A/B, instructor | Attempt cross-student enrollment/progress/attempt/document/certificate reads and writes through APIs and direct SDK; attempt admin API, answer-key and audit access. | Unauthenticated 401, forbidden access 403/404 or rules denial as designed; no data disclosure; instructor audit export denied. Front-end redirects alone are insufficient. | Not run | |
| B6 | Session / student | Sign in, refresh token, expire token/cookie, sign out, revisit protected API/page. | Cookie is HTTP-only and secure in production; sign-out clears it; real APIs/rules reject expired/invalid tokens. Cookie presence alone never grants data access. | Not run | |
| B7 | Audit / admin | Perform agreed course/enrollment/discount/account actions; inspect audit records/export. | Correct actor/action/entity/time, no secrets; agreed coverage and retention documented; unauthorized modification denied. | Not run | |
| B8 | Notifications / student, admin | Trigger registration/enrollment/completion notices through configured email provider; check recipient and content. | Actual delivery verified (not just log/success response), approved wording/links, no another learner's data. | Not run | |

### C. Course and assessments

| ID | Criterion / role | Steps | Expected result | Pass / Fail / Exception | Evidence / defect / retest |
|---|---|---|---|---|---|
| C1 | Native hierarchy / student | Open AC1N; compare course/module/lesson counts, order and navigation with approved inventory; inspect representative M00–M11 lessons. | Correct three-level hierarchy; all expected content available; no presenter/storyboard/SCO-navigation artifacts; real instructional references preserved. | Not run | |
| C2 | Media and content management / admin, student | Update a disposable text/media/PDF/interactive lesson as admin; verify learner rendering and access controls. | Approved content editable and correctly delivered; restricted lesson/assessment data not publicly exposed. | Not run | |
| C3 | Final AC1 SCORM 2004 / student | Record actual package hash; launch, initialize, interact, suspend/exit, sign out/in and reopen. | Supported 2004 runtime initializes; location/suspend state and emitted progress survive sessions; errors visible and logged safely. | Not run | |
| C4 | SCORM 1.2 / student | Repeat launch/suspend/exit/resume with representative 1.2 package; record runtime fields. | 1.2 initialize/commit/finish and resume behave according to supplied package data. | Not run | |
| C5 | SCORM scoring / student, instructor | Complete/pass/fail each supported package; reopen/repeat, compare raw runtime emissions with dashboard/report. | Correct score/completion/success mapping and durable results; no unearned completion; data limitations explicitly recorded. | Not run | |
| C6 | SCORM isolation / student A/B | Request another learner's runtime/content token; commit to foreign enrollment; test expired/cancelled access. | Ownership/status checks prevent unauthorized runtime writes and training access; staff exceptions follow approved matrix. | Not run | |
| C7 | Native quiz grading / student | Submit a known correct/incorrect answer set; compare calculated score and feedback. | Server-side grading matches approved keys; explanations/review correct; raw answer keys unavailable before authorized review. | Not run | |
| C8 | Randomized exams / student | Use at least three recorded seeds/attempts and two fixture accounts against the approved randomized bank; compare served/persisted order and grading. | Question/pool selection follows approved configuration; seed replay grades the same served questions; order varies across the test set. Document any required answer-choice randomization separately. | Not run | |
| C9 | Passing threshold / student | Submit just below, exactly at, and above approved score threshold in disposable assessments. | Only at/above threshold passes; failed attempts cannot complete the quiz/award credit. | Not run | |
| C10 | Attempt limits / student | Use finite configured cap, per-quiz override and agreed unlimited behavior; submit beyond cap and concurrent last-slot requests. | Attempt counter and API enforce approved cap (exhausted submissions rejected, currently 429); UI communicates remaining/exhausted attempts; concurrency does not bypass limit. | Not run | |
| C11 | Progress integrity / student | Complete text lessons; resume; try generic completion of quiz/SCORM/GPT/interview, mismatched course IDs, duplicate/foreign progress. | Required completion paths enforced; progress scoped to enrollment/course, deduplicated and accurate; no premature 100%. Time-on-task only reflects emitted/supported tracking, not invented values. | Not run | |
| C12 | Inactive enrollment / student | Use disposable cancelled/expired enrollments to fetch lessons/quizzes and submit progress/assessment completion. | Training access/credit denied consistently; historical report access matches approved policy. | Not run | |

### D. Payments and promotions

Student payment processing and existing EFVS student payment arrangements are separate from EFVS-to-TTS ACH subscription billing. Use provider test mode or an explicitly approved operational payment exercise; never use a real charge merely to tick this checklist.

| ID | Criterion / role | Steps | Expected result | Pass / Fail / Exception | Evidence / defect / retest |
|---|---|---|---|---|---|
| D1 | Paid enrollment / student | Complete checkout; wait for verified fulfillment; replay the same test event; reopen My Courses. | Correct paid order/payment/invoice linkage, one usable fresh enrollment, correct course/learner, receipt and enrollment confirmation. | Not run | |
| D2 | Existing arrangements / EFVS, admin | Exercise EFVS-approved existing/prepaid/invoice-settlement workflow; cancel/abandon a separate checkout. | Existing student payment confirmations work without double charge; abandoned/unpaid checkout grants no credit; approved administrative grant is audited. | Not run | |
| D3 | Promo / student | Test valid, expired, invalid, exhausted and course-restricted codes; compare discount, provider total and stored amount. | Correct eligible price/redemption; invalid discounts rejected without bypass; no duplicate redemption on replay. | Not run | |
| D4 | Military/veteran / student | Test approved eligibility verification with eligible/ineligible fixtures and replay. | Approved military price only for eligible users; redemption and receipts correct, minimal verification data retained. | Not run | |
| D5 | Refund/revocation / admin, student | Run approved test refund/cancellation and duplicate webhook delivery; retry training access. | Payment/enrollment state and access follow approved refund policy; idempotent events; unresolved revocation is blocking or explicitly excepted. | Not run | |
| D6 | Production payment safety / admin | Inspect release configuration through authorized deployment tools without exposing values; test signature rejection and disabled dev checkout. | Correct environment keys and signed webhooks; test checkout disabled in production; no secret/card data in logs. | Not run | |

### E. Certificates and reports

| ID | Criterion / role | Steps | Expected result | Pass / Fail / Exception | Evidence / defect / retest |
|---|---|---|---|---|---|
| E1 | Conditional certificate / student | Request certificate before requirements, then finish approved course; repeat/concurrently request issue. | No early/inactive-enrollment award; one certificate bound to enrollment with unique EFVS number; repeated requests return same certificate. | Not run | |
| E2 | Template/print / student | View/download and Print/Save as PDF on approved desktop/mobile browser. | Learner legal/display name per approved policy, course, completion date, unique ID and EFVS branding; David Ibarra, Founder, Eagle Flight Vertical Solutions signature block; no clipping. | Not run | |
| E3 | Disclaimer/email / student | Inspect PDF/page and actual completion email; follow private certificate link. | Approved FAA-training-only disclaimer (not an FAA certificate), correct certificate/recipient; authorized download works, other learner denied. | Not run | |
| E4 | Dashboards/analytics / student, staff | Compare student report and class KPIs/activity feed with known enrollments, progress, scores and timestamps. | Correct totals/averages/course associations and scope; refresh interval and event coverage documented, not claimed real time without evidence. | Not run | |
| E5 | CSV / staff | Export enrollments, training-history, progress, assessments, certificates, students; admin exports audit. Open with UTF-8 CSV tool and reconcile columns/rows/IDs; test special characters. | Accurate authorized files and certificate IDs, spreadsheet safety checked; capped exports not misrepresented as full datasets. Instructor audit denied. | Not run | |
| E6 | PDF reports / student, staff | Use Print/Save as PDF for selected learner/admin reports including multi-page data. | Complete readable branded report, correct filters/totals, no hidden rows/clipping or foreign data. | Not run | |
| E7 | Course/record portability / admin | Export course JSON and agreed student records/assets; compare tree/counts and IDs with approved source; validate receiving/import mapping on isolated data. | Complete agreed delivery, protected question content, usable associations/instructions; no claim of proven round trip until tested. At endpoint limits arrange reconciled administrative export. | Not run | |

### F. Technical readiness and operations

| ID | Criterion / role | Steps | Expected result | Pass / Fail / Exception | Evidence / defect / retest |
|---|---|---|---|---|---|
| F1 | Performance / TTS, EFVS | Agree workload, 500+ concurrency, duration, network/devices, cache, payloads and percentile; authorize staging run; execute runner and separate browser measurements below. | Reviewed p95 (if agreed) <3s course page and <1s API at agreed load; actual concurrency/user distribution recorded. HTTP fetch alone is not browser/user acceptance. | Not run | |
| F2 | Daily backup / operator | Inspect actual schedule, retention, least-privilege access, full collection coverage, latest completed job and alert test; inspect Storage/Auth/config coverage. | Daily usable backup and approved retention/location; alerting works; excluded data has approved recovery plan. | Not run | |
| F3 | Restoration / operator | Execute non-destructive isolated restore procedure in operations runbook Section 2; reconcile baseline and asset/account links. | Restored data validated, operation/evidence IDs and measured RPO/RTO recorded; no production overwrite. | Not run | |
| F4 | Availability/failover / operator | Review 99.9% measurement/exclusions/remedies; inspect probes/monthly report and perform agreed safe failover/alert/rollback exercise. | Agreed evidence of supported end-to-end behavior; managed-provider marketing alone is insufficient. | Not run | |
| F5 | Security evidence / EFVS, TTS | Review TLS/RBAC/API/rules behavior, penetration-test scope/findings/retests, dependencies and applicable SOC 2 Type II evidence/customer responsibilities. | Required safeguards demonstrated; findings resolved/accepted; no unsupported platform SOC 2 claim. Rules compilation is not behavioral testing. | Not run | |
| F6 | Operations/portability approval / EFVS | Review runbook contacts/hours/severities, retention/RPO/RTO, AWS-to-GCP provider difference, support escalation and offboarding/export procedure. | Terms explicitly agreed; no invented guarantees/transition fees; contacts verified and sample exports approved. | Not run | |

### G. Deployment and handover

| ID | Criterion / role | Steps | Expected result | Pass / Fail / Exception | Evidence / defect / retest |
|---|---|---|---|---|---|
| G1 | Delivery Package / EFVS admin | Review branded LMS, actual AC1 import/version record, forms database, admin access/guidance, configured assessments/certs, learner/class reports, subdomain/release/rollback records. | Every Delivery Package item delivered and accessible to authorized EFVS contact; credentials transferred securely. | Not run | |
| G2 | Architecture assessment / EFVS, TTS | Review requirement-by-requirement evidence, supported functions/limits and future Academy Phase 2/3 readiness. | Baseline and unresolved gaps explicit; future work distinguished from launch; source-code transfer not implied. | Not run | |
| G3 | Defects/retests / EFVS, TTS | Review every failed/not-run item and release-specific fix/retest; review exception register. | Blocking defects resolved before launch or explicitly accepted in writing; no silent passes or unapproved exceptions. | Not run | |
| G4 | Separate approvals / EFVS authorized representative | Sign course/platform acceptance, then separately authorize production deployment; record release/scope and conditions. | Both written records exist. Proposal signature, payment, documentation or passing build alone does not authorize production or recurring billing. | Not run | |

## Performance record

Read the operations runbook Section 4 for environment settings, remote/write safeguards and measurement limitations. The runner defaults to read-only partial coverage. Full HTTP profile needs all fixtures, opt-in progress writes, mixed mode, and at least 500 workers. It resets only a designated disposable non-assessment lesson to incomplete; it is not a simulation of independent learner accounts. Do not reuse real enrollment/token fixtures.

| Run / evidence | Release / environment | Workload / distinct users / workers / duration / cap | Endpoint | p50 / p95 / p99 ms | Errors / timeouts / achieved RPS | Browser/device/media evidence | Result |
|---|---|---|---|---|---|---|---|
| Not run | | | | | | | |

## Defects and exceptions

| ID / related UAT IDs | Severity / observed vs expected | Owner / target date | Fix and retest evidence / release | Exception scope, risk, controls and expiry | EFVS approver / dated written record |
|---|---|---|---|---|---|
| Pending execution | | | | | |

## Written sign-off (not granted)

- Executed UAT report and evidence archive: ____________________
- Outstanding blocking items resolved/retested or explicitly approved exceptions: ____________________
- EFVS authorized representative / role: ____________________
- **Written course/platform acceptance**, release/scope/conditions, signature and date: ____________________
- **Separate production deployment authorization**, release/window/conditions, signature and date: ____________________
- TTS handover acknowledgement and operational owner: ____________________

No sign-off is inferred from creation of this document. DNS/hosting, backup enablement and real restoration, load-test execution, UAT execution, production email setup, and written acceptance remain operational actions outside this implementation task.
