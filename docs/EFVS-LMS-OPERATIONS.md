# EFVS UAS Training Academy — Operations Runbook

## Scope and approval status

Source: signed TTS/EFVS proposal, printed pp. 3 (Phase 4 and Delivery Package), 6–7 (operations and technical verification), 10 (recovery/support/transition), and 13 (acceptance; PDF page 15 after inserted NDA).

This runbook is a delivery artifact, **not evidence that controls are enabled or tests have passed**. Infrastructure enablement, actual recovery exercises, performance runs, UAT, and production authorization remain EFVS/TTS operational actions. Proposed retention periods, coverage hours, response/recovery objectives, and transition windows below require written agreement; they create no SLA, service credits, or additional fees.

The implementation uses Firebase/Google Cloud, not AWS. The proposal requests an AWS backup/recovery description: EFVS/TTS must approve this provider substitution or specify the required AWS scope before acceptance. Do not claim that AWS backups exist.

Deployment inventory to complete at handover:

| Item | Record / owner |
|---|---|
| Academy | `academy.efvertical.com`; DNS/hosting configuration and rollback evidence: pending TTS/EFVS |
| Corporate website | Remains on GoDaddy; EFVS controls changes and reciprocal Academy links |
| Firebase project/database | `dvn-efvs-eagle-flight` / `(default)`; verify the approved environment before commands |
| Hosting release | Provider, deployment ID, source commit, region, runtime: pending deployment engineer |
| Backup configuration | Schedule/resource IDs, database location, export bucket if applicable: pending |
| Administrative handover | Named EFVS admin, MFA/IAM access review, course-import inventory and configuration record: pending |

## 1. Backups

### Required coverage and retention

| Item | Procedure / proposed policy |
|---|---|
| Frequency | Daily managed Firestore database backup **or** automated full export; choose and record the mechanism |
| Firestore coverage | All collections: courses, modules, lessons, enrollments, progress, quiz/exam attempts and banks, SCORM metadata/runtime, certificates, student-document metadata, team members/roles, orders/payments/invoices, discounts/redemptions, registration forms/submissions, and audit records |
| Retention | Proposed 30 daily restore points; EFVS approves duration, privacy obligations, budget, and any legal hold before enablement |
| Monitoring | TTS checks job success, age of newest usable backup, failures, and retention daily; alert on failed job or backup age exceeding 24 hours |
| Authorized contacts | EFVS decision maker: David Ibarra (or named delegate); TTS operator and backup custodian: named in Section 3 |
| Evidence | Schedule configuration, successful backup/export operation ID, timestamp, scope, retention policy, access review, and restoration-test record |

Firestore backup is not a complete platform backup:

- Firebase Storage/GCS: certificate PDFs under `student-documents/<uid>/certificates/`, learner-uploaded documents, and any stored media/SCORM objects need a separately approved backup/versioning and retention policy. Include the actual object inventory and private-access validation; metadata alone does not preserve uploaded files. Certificate regeneration is a recovery option only after a tested rendering workflow, not a substitute for object backup.
- Firebase Authentication: maintain a separately approved restricted user-account recovery/export procedure. Firestore backups do not restore Auth identities or UID associations.
- Rules/index definitions, hosting/runtime configuration, source release, and SCORM filesystem assets: preserve versioned release artifacts and deployment records. Secrets stay in an approved secret manager, not in source, ordinary exports, or incident attachments; document secure recovery of secret references and access.
- Third-party payment/email services: preserve provider references and reconciliation procedures; do not export payment-card data.

### Enablement checklist (not executed by this deliverable)

1. Obtain written approval for mechanism, retention, location, cost, contacts, and recovery objectives. Inventory all non-Firestore assets above.
2. For **managed backups**, configure a daily schedule for the selected database and approved retention. Managed backups are database resources, not files in a customer export bucket; document their own IAM and restore permissions.
3. For **scheduled exports**, provision a private compatible-location GCS bucket and an authenticated scheduled job invoking a full Firestore export. Omit collection filters for full coverage. A Cloud Scheduler entry alone does not run a CLI command: specify the authenticated API/job target, service account, and schedule/time zone (proposed 03:00 UTC).
4. Use least-privilege backup/restore and bucket permissions; separate routine backup execution from restore approval. Restrict operators to named personnel, use MFA for human access, and review access quarterly and at offboarding. For export buckets enforce public-access prevention and uniform bucket-level access; configure lifecycle retention only after approval.
5. Verify the first completed backup/export and its scope; configure failure/staleness alerts and retain evidence. Configure separate Storage/Auth/configuration protection.
6. Record PITR and database deletion-protection settings separately. PITR is not a daily backup or an unlimited history: if enabled it offers a limited recovery window (up to seven days, bounded by earliest available version time). No setting is assumed enabled here.

## 2. Recovery and restoration test

| Objective | Proposed target, subject to agreement and demonstrated recovery |
|---|---|
| RPO | At most 24 hours for records protected by successful daily backups; a missed job breaches this objective |
| RTO | At most 4 hours for a scoped data incident; 8 hours for database/application recovery. Targets are unverified and depend on data volume and dependency recovery |

### Restore procedure

1. Declare an incident, identify impacted records/time range, preserve logs, and contact the EFVS approver and TTS operator. Record actual backup freshness and likely data loss. Prevent further damaging writes only through an approved incident action.
2. Select a completed pre-incident backup/export. Verify source project/database, time, scope, location, credentials, and destination. Obtain approval before any production overwrite, import, deletion, or cutover.
3. Restore to an **isolated non-production destination first**, with restricted IAM and outbound email/payment jobs disabled. A managed backup restores into a **new database in its supported project/location**, not directly over the live default database. Do not assume cross-project managed restore or a single-collection restore is available. PITR uses its supported clone/export workflow when enabled; it is distinct from managed-backup restore. A GCS export uses the Firestore import workflow with explicitly scoped source-bucket/destination-project permissions.
4. Wait for the restore/import operation to complete and retain operation IDs and logs. Validate document counts, IDs, field types/timestamps, enrollment-to-user/course references, deduplicated progress, quiz results, and certificate identifiers against the recorded baseline. Certificate IDs must remain unique and linked; they need not be contiguous.
5. Restore/test required object assets and account associations separately. Deploy/review destination rules and indexes, application database selection, configuration, and secret access; database restore alone does not reconstitute the whole service. Verify a representative student/admin sign-in, lesson, assessment, report, and private certificate download without sending real notifications or charges.
6. For partial recovery, compare the isolated restore with current production and prepare a field/document reconciliation plan preserving legitimate post-backup changes. Do not import an old full database into production as an assumed partial fix. EFVS approves the exact reconciliation/cutover and rollback procedure before execution.
7. Record actual RPO/RTO, validation evidence, operator/approver, exceptions, and rollback readiness. After approved recovery, monitor the service, record an audit event through the authorized process, notify contacts, and review root cause.

### Required practical restoration test

Before launch, create a synthetic fixture in an isolated test database and record its IDs, field values/types, counts, and checksum. Capture a completed backup/export containing it; restore into a **different empty isolated destination** and compare against that baseline. No production or learner record needs to be deleted. Include related progress/certificate metadata, object recovery, IAM isolation, and application connectivity. Record failures and retest; a configured backup is not a passed restore test.

| Date / operator / approver | Source backup and operation ID | Destination | Baseline and checks | Actual RPO / RTO | Result / evidence / retest |
|---|---|---|---|---|---|
| Pending | Pending | Pending | Pending | Not measured | NOT RUN |

## 3. Support, coverage, escalation, and incidents

Complete and approve this contact register before launch. Do not invent email addresses or imply an unstaffed 24/7 service.

| Responsibility | Named contact and secure channel | Coverage / time zone / fallback |
|---|---|---|
| TTS primary support intake | To be confirmed | Proposed business hours; exact weekdays, hours, holidays, and time zone to be agreed |
| TTS technical escalation / incident lead | To be confirmed | Backup operator and out-of-hours arrangement to be agreed |
| EFVS business/data approver | David Ibarra or authorized delegate; channel to be confirmed | Delegate and emergency number to be confirmed |
| Hosting/Firebase/payment/email escalation | Provider support references held by TTS | Entitlement and escalation channel to be verified |

| Severity | Examples | Proposed acknowledgement target during agreed coverage |
|---|---|---|
| SEV-1 | Academy unavailable, widespread paid-enrollment failure, suspected unauthorized learner-data access | 2 business hours; engage technical lead and EFVS immediately on triage |
| SEV-2 | Core lesson/quiz/certificate workflow broken with limited impact | 1 business day; technical lead owns workaround and remediation |
| SEV-3 | Cosmetic or isolated issue with workaround | 3 business days; triage into agreed backlog |

These are acknowledgement objectives, not resolution guarantees. Agree update frequency and out-of-hours handling in the service schedule. Proposed maintenance notice is 48 hours for planned work; emergency security changes require prompt notice and an incident record. Track discovery, acknowledgement, containment, restoration, customer updates, evidence preservation, and follow-up. Notify EFVS promptly of actual unauthorized access/use/disclosure in accordance with the NDA and applicable legal obligations; do not wait for ordinary support targets.

## 4. Availability, capacity, and performance measurement

- Requested availability is **99.9%**; it is not asserted achieved or guaranteed here. Agree service boundary, sampling, exclusions, maintenance treatment, reporting, and remedies before describing a contractual SLA.
- Proposed measurement: external checks every 60 seconds from at least two locations for public landing/catalog API, plus an authorized synthetic learner workflow. Validate HTTP status and expected body, not just TCP reachability. A redirect to sign-in is **not** proof that protected learning works. Store probe results, correlate provider logs, alert the on-call contact, and report monthly.
- Compute availability as `(eligible minutes - unavailable eligible minutes) / eligible minutes * 100`. Agree multi-location failure confirmation, missing-sample treatment, and start/end rounding; retain raw incidents and maintenance separately. Exclusions must be explicitly agreed, not silently removed. A 30-day month at 99.9% allows 43.2 unavailable minutes under that definition.
- Inventory hosting and database failure domains and dependency behavior. Firestore multi-region infrastructure does not prove end-to-end hosting failover, email delivery, or payment recovery. TTS must document supported automatic failover and demonstrate/agree a safe failure exercise, alerting, rollback, and recovery evidence. No application failover test is claimed completed.
- The no-fixed-course/student-cap model does not imply infinite capacity. Agree fair-use/service quotas, fixture mix, authentication distribution, network/devices, cache state, payload sizes, and test duration. Proposed performance percentile is p95; EFVS/TTS must approve it because the proposal does not choose a percentile.
- `scripts/load-test.mjs` measures full HTTP bodies: 500+ workers, page p95 <3 seconds, API p95 <1 second, per-endpoint error rate <1% (proposed additional criterion). It rejects redirects, enforces timeouts, and separates endpoint results. One shared token/fixture is a backend contention profile, **not 500 distinct authenticated learners**. Browser rendering/hydration, media, mobile/network conditions, and representative-user sessions require separate UAT/browser measurement. Third-party delays must be identified, not hidden.

### Load-run procedure (execution is out of scope)

Use Node 22+ (native fetch and AbortSignal support), disposable staging users/enrollments, and a non-assessment progress lesson that can safely be reset incomplete. Never use real learner records. Tokens are short-lived secrets: inject through the shell environment/secret runner; do not paste into command history, tickets, or committed files.

Local read-only smoke run, with a separately running local server:

```sh
BASE_URL=http://localhost:3000 CONCURRENCY=5 DURATION=5 node scripts/load-test.mjs --scenario=mixed
```

After separate staging-load authorization, set `BASE_URL` to the approved HTTPS staging origin; inject `TOKEN`, `COURSE_ID`, `LESSON_ID` (quiz), `ENROLLMENT_ID`, and `PROGRESS_LESSON_ID` (different disposable non-assessment lesson). Then, in Bash:

```sh
ALLOW_REMOTE_LOAD_TEST=true ALLOW_PROGRESS_WRITES=true CONCURRENCY=500 DURATION=60 node scripts/load-test.mjs --scenario=mixed --require-full-profile
```

Use equivalent environment assignments in PowerShell. The write scenario sends `completed:false` and recalculates progress; protect fixtures accordingly. `REQUEST_TIMEOUT_MS` defaults to 10000; `MAX_REQUESTS` defaults to 100000 per group to bound samples/memory. Groups run sequentially, each with the configured concurrency/duration; RPS uses actual elapsed time including response drain. A request cap may shorten the run; record it and raise it within runner limits for an agreed sustained test. Missing optional fixtures are labelled partial coverage; strict full-profile validation fails before traffic if required configuration is absent. Full-profile mode checks configured worker count, not achieved simultaneous users. Record endpoint results, duration, cap, traffic mix, worker count, achieved load, error statuses, generator capacity, environment/release, and separate browser results in UAT. Do not disable protections to obtain a passing result. No remote test is authorized merely by documenting this command.

## 5. Security safeguards and evidence

| Control | Implementation / verification obligation |
|---|---|
| Transport | Verify HTTPS redirects, certificate validity and TLS policy on the chosen host; local source does not prove deployed TLS configuration |
| Authentication | Firebase Auth; `__session` HTTP-only navigation cookie. Middleware checks presence only; API token verification and Firestore rules are authoritative. Validate cookie expiration/sign-out and stale-token denial |
| Authorization | Approved student/instructor/admin matrix; server authorization plus Firestore rules. Test ownership, inactive enrollment, assessment answers, staff-only APIs and exports. Admin SDK bypasses rules: API tests are required in addition to rules tests |
| Rules and assets | Compile/deploy reviewed rules/indexes; run behavioral emulator tests and private Storage object checks. Do not treat compilation as proof of authorization correctness |
| Secrets | Server-only service credentials in approved secret/deployment manager; least privilege, access reviews and rotation. Public Firebase config is not an access-control boundary |
| Audit | Validate agreed account/admin/payment/export actions against `auditLogs`; retain according to approved policy. Audit CSV is administrator-only |
| Abuse controls | Per-instance in-memory throttles are best-effort only; review shared/edge protection, alerting and denial-of-service behavior before load acceptance |
| Pen-testing | Proposed annually and after major security-sensitive changes; agree scope/cadence, independent tester, remediation deadlines and retest evidence. This code review is not a completed penetration test |
| SOC 2 Type II | No compliance claim until applicable provider reports, scope, exceptions, period and customer responsibilities are reviewed. A cloud-provider report alone does not certify TTS, EFVS, or the entire LMS |

## 6. Data export and portability

EFVS owns its curriculum, branding, and student records. TTS retains underlying platform/pre-existing software rights; portability is not source-code transfer.

| Data | Format / authenticated route | Current scope / limit to reconcile |
|---|---|---|
| Enrollments and training history | CSV, `/api/admin/reports/export?type=enrollments` or `type=training-history` | Up to 5000 enrollment records; these are aliases, not a complete event-history dump |
| Lesson progress | CSV, `type=progress` | Up to 10000 records |
| Assessment results | CSV, `type=assessments` | Up to 10000 native quiz attempts; confirm separately requested SCORM/exam detail |
| Certificates and IDs | CSV, `type=certificates` | Up to 5000 records; PDFs transferred separately |
| Student records | CSV, `type=students` | Up to 5000 team-member records; validate student-role filtering and lookup completeness |
| Audit | CSV, `type=audit` | Administrator only; latest 5000 records |
| Course tree | JSON, `type=course&courseId=<approved-id>` | Course, modules, lessons; includes confidential assessment content. Not a database/object backup or a proven round-trip import format |
| Reports | Browser Print / Save as PDF on learner/admin reports | Validate complete layout and selected filters; not an automated archival-PDF API |

Staff use `/portal/admin/reports` or an API request authenticated with their Firebase ID token. Admin approval is required for audit exports; course question keys and learner PII must remain restricted. Request procedure: EFVS authorized contact specifies dataset, date/course scope, destination, and authorized recipient; TTS verifies authority, records the request, generates the export, reconciles counts/identifiers with source records, transfers over an approved encrypted access-controlled channel, and records receipt. Never send access tokens or unrestricted download links in ordinary email.

These capped endpoints **must not be represented as complete backups or unlimited full exports**. At/near limits, or when referenced people/course lookups are incomplete, TTS must arrange an approved paginated/admin export and reconcile source totals before delivery. A full transition includes agreed course/media/SCORM files, training records, certificate IDs/PDFs, and schema/version/association instructions. Validate sample CSV/JSON/PDF files before launch; test import mapping separately rather than promise automatic re-import.

## 7. Offboarding and transition

1. Verify an authorized written request, receiving custodian, scope and secure transfer destination. Agree the transition window **before execution** (proposed 30 days, not a contractual default), responsibilities, access continuity, and receipt validation.
2. Deliver agreed exports and transfer instructions from Section 6, with record counts, identifiers, field/version mapping, media/SCORM inventory, and certificate associations. Record DNS/subdomain configuration and handover steps here/in the deployment record; do not assume the GoDaddy corporate site migrates.
3. Agree active-data retention, legal holds, backup expiry, and deletion schedule in writing. Stop unauthorized use; retained legal/backup copies remain confidential under the NDA and documented retention controls. Avoid restoring deleted data into active use without reconciliation.
4. Obtain explicit approval for each destructive deletion, carry it out through the authorized operational process, revoke unneeded access, and confirm return/deletion and any retained exceptions in writing. No automatic destructive offboarding job is configured here.
5. No unapproved transition fee applies. Any separately requested out-of-scope assistance requires prior mutual written agreement; do not condition included exports on a newly invented charge.

## 8. Handover and launch gates

- [ ] EFVS/TTS approve provider substitution, baseline requirements, service schedule, support contacts/hours, retention, RPO/RTO, capacity/fair-use and export procedures.
- [ ] DNS/hosting configured for Academy only; deployment/import inventory, admin guidance/access, release and rollback records delivered; corporate site remains on GoDaddy.
- [ ] Daily backup enabled, first run verified; Storage/Auth/config recovery covered; restore exercise and failover evidence reviewed.
- [ ] Production email configured: `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `SMTP_FROM_EMAIL` (Microsoft Graph implementation despite SMTP variable name); permissions and actual enrollment/certificate delivery verified. Other SMTP transports are not assumed implemented.
- [ ] Uptime checks and incident alerts verified; security/rules/TLS evidence and unresolved dependency/code findings reviewed.
- [ ] Agreed staging HTTP load and browser/mobile tests executed and recorded; no production load run without separate authorization.
- [ ] Joint final AC1 SCORM 2004 workflow and representative SCORM 1.2 checks completed; native AC1N completion alone is insufficient.
- [ ] Delivery Package and future-architecture assessment reviewed; blocking defects corrected/retested or exceptions explicitly accepted in writing in `EFVS-LMS-UAT.md`.
- [ ] EFVS written course/platform acceptance and **separate written production authorization** recorded. Neither this runbook, a build, nor payment constitutes acceptance or authorizes recurring billing.
