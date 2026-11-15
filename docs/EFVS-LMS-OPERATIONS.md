# EFVS UAS Training Academy — Operations Runbook

Operational procedures required by the signed TTS proposal: backups and
recovery, support and escalation, availability, security safeguards,
data portability, and offboarding. Where a value is a *target* rather
than a contractually agreed SLA, it is labeled as such.

---

## 1. Backups

| Item | Value |
|---|---|
| Schedule | Daily (Firestore managed export / scheduled backup) |
| Coverage | All Firestore collections, incl. `enrollments`, `lessonProgress`, `lms_quiz_attempts`, `certificates`, `courses`, `courseModules`, `courseLessons`, `teamMembers`, `orders`, `invoices`, `auditLogs`, form submissions |
| Not covered by Firestore backup | Firebase Storage objects (certificate PDFs under `student-documents/`) — backed up via GCS versioning/lifecycle on the bucket, or regenerated (certificates are re-renderable from Firestore records) |
| Retention | 30 daily restore points (suggested default — confirm with EFVS before launch) |
| Storage access | Firebase project IAM only: `roles/datastore.owner` or equivalent on the backup schedule; backup bucket restricted to service account + authorized admins |
| Authorized contacts | EFVS administrator (David Ibarra), TTS deployment engineer |

### Enablement (to be configured at deploy time)

1. GCP Console → Firestore → **Backups** → create schedule: daily, retention 30 days, all collections.
2. Or scheduled export: `gcloud firestore export gs://<backup-bucket> --collection-ids=<list>` via Cloud Scheduler job at 03:00 UTC.
3. Restrict the backup bucket: uniform bucket-level access, no public access, lifecycle rule deleting objects > 30 days (if using exports).

## 2. Recovery

| Objective | Target (not a contracted SLA) |
|---|---|
| RPO | ≤ 24 h (daily backups) |
| RTO | ≤ 4 h for single-collection restore; ≤ 8 h full project |

### Restore procedure

1. Identify the restore point (GCP Console → Firestore → Backups → point-in-time or scheduled backup).
2. For a **point-in-time** restore: use Firestore PITR (if enabled, 7-day window) or the nearest daily backup.
3. Restore to a **staging project first**; verify record counts against the export manifest.
4. For partial restores, export the affected collections and re-import (`gcloud firestore import`) or copy docs via a reconciliation script.
5. Validate: enrollment counts, latest `lessonProgress` timestamps, certificate numbers contiguous.
6. Record the restore in `auditLogs` and notify the authorized contacts.

### Restoration test

- **Requirement:** a practical restoration test must be performed and documented before launch sign-off.
- Procedure: pick a non-production collection (or a staging copy), delete a known document, restore from the previous night's backup, verify the document returns with identical field values. Record date, operator, backup used, elapsed time, and result in this document.
- **Status:** ☐ not yet performed — schedule during Phase 4 deploy.

## 3. Support & Escalation

| Item | Value |
|---|---|
| Channel | Email to TTS support; emergency contact per contract |
| Coverage | Business hours (define exact window with EFVS before launch) |
| Severity 1 (Academy down, payments broken) | Response target: 2 business hours |
| Severity 2 (core feature broken: enroll/quiz/cert) | Response target: 1 business day |
| Severity 3 (cosmetic, single-user, workaround exists) | Response target: 3 business days |
| Escalation | Support → TTS deployment engineer → EFVS admin (David Ibarra) |
| Maintenance notice | 48 h advance email for planned maintenance |

> Response targets are internal objectives unless separately agreed in
> writing — the proposal explicitly disallows implying unagreed SLAs or
> service credits.

## 4. Availability

- **Target:** 99.9% uptime (proposal requirement). Measurement: uptime checks (e.g., GCP/StatusCake) hitting `/` and `/portal/courses` every 60 s; monthly report retained for EFVS review.
- **Failover:** hosting platform managed (Vercel/Firebase Hosting edge + Firestore multi-region). No manual failover runbook required for the App Engine/Firestore tier; database failover is automatic within the region.
- **Status page / outage notice:** post banner or maintenance page on `academy.efvertical.com` during Sev-1 incidents.

## 5. Security Safeguards

| Control | Implementation |
|---|---|
| Transport | HTTPS only; TLS 1.2+ via hosting platform |
| Authentication | Firebase Auth email/password; `__session` HTTP-only cookie (55 min) verified server-side |
| Authorization | RBAC `admin` / `instructor` / `student` on `teamMembers.role`; enforced in API routes (`requireLmsAdmin`/`requireLmsStaff`/`requireLearner`) and `firestore.rules` |
| Learner data | Enrollment/progress/quiz writes require a verified ID token; server checks `enrollment.studentId === actor.studentId` |
| Secrets | Server-only env vars (`AZURE_*`, `STRIPE_*`, `FIREBASE_*`); only `NEXT_PUBLIC_*` exposed client-side |
| Audit | Admin/staff/payment events written to `auditLogs`; export via `/api/admin/reports/export?type=audit` |
| Pen-testing | Cadence: at least annually + after major releases; findings remediated by severity |
| SOC 2 Type II | **Not claimed** — evidence must be produced/reviewed before any compliance claim (per proposal) |

## 6. Data Export & Portability

EFVS owns all curriculum, branding, and student records.

| Export | Format | Path |
|---|---|---|
| Enrollments / training history | CSV | `/portal/admin/reports` → *Enrollments* / *Training history* (or `GET /api/admin/reports/export?type=enrollments|training-history`) |
| Lesson progress | CSV | `?type=progress` |
| Assessment results | CSV | `?type=assessments` |
| Certificates (incl. certificate numbers) | CSV | `?type=certificates` |
| Student records | CSV | `?type=students` |
| Audit log | CSV (admin only) | `?type=audit` |
| Full course content (course + modules + lessons) | JSON | `?type=course&courseId=<id>` — re-importable |
| Learner-facing reports | PDF | `/portal/reports` and `/portal/admin/reports` → Print / Save as PDF |

Access: staff role (`admin`/`instructor`) required; requests authenticated
with a Firebase ID token. Bulk or unusual exports can be requested via
the support channel.

## 7. Offboarding & Transition

- **Transition window:** 30 days from written request (suggested default — confirm).
- On request, TTS delivers a full export: Firestore collection dumps (JSON) + all CSV reports above + certificate PDFs.
- **Data retention after transition:** records retained for the agreed window, then deleted; deletion confirmed in writing. No unapproved transition fees.
- DNS handover: `academy.efvertical.com` CNAME/records documented in `docs/EFVS-LMS-DEPLOYMENT.md` (created at deploy time).

## 8. Outstanding operational actions (before launch)

- [ ] Provision `academy.efvertical.com` (DNS + hosting project)
- [ ] Enable the daily Firestore backup schedule + verify first run
- [ ] Perform and record the restoration test (Section 2)
- [ ] Set `AZURE_TENANT_ID` / `AZURE_CLIENT_ID` / `AZURE_CLIENT_SECRET` / `SMTP_FROM_EMAIL` for notification emails
- [ ] Configure uptime checks + alerting contacts
- [ ] Run `scripts/load-test.mjs` against staging; record results in `docs/EFVS-LMS-UAT.md`
- [ ] UAT executed by EFVS; written acceptance + production authorization received
