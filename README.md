# Elrazi E-Exam

**Independent cloud examination platform for Elrazi University.**

Elrazi E-Exam is a dedicated examination system, separate from Ultimate Medical and designed to integrate with Elrazi Digital Core later through a controlled API contract.

## Product modules

- **Student Exam Portal** — identity enrollment from the student's own device, approved student sign-in, assigned examinations, timed MCQ sessions, answer review and submission, plus the student's own results after formal publication.
- **Elrazi Control Center** — scoped administrative access for identity review, academic record linkage, student provisioning, question-bank review, exam preparation, live monitoring, private administrative result review after exam closure and grading.
- **Exam engine** — server-authoritative timers, immutable attempt snapshots, randomized question/option order, idempotent answer saves and automatic grading.
- **Operations** — audit history, notifications, exports, backups and operational monitoring.

## Identity enrollment and academic eligibility

- Students submit an identity enrollment request from a phone or computer and capture an accepted identity document (passport, national ID, or birth certificate).
- The enrollment flow supports guided capture, OCR extraction, student review and a separate live-face verification step where the document supports face matching.
- A submitted enrollment remains **PENDING** until an authorized university reviewer verifies the student against official university records.
- Birth certificates without a portrait require an approved alternative verification path; automated face matching is not assumed.
- Approval links the verified identity to the university student record and its current academic programme, cohort, year, semester and course registrations.
- Only approved students with a valid academic registration and exam assignment may start an attempt.
- Identity images and temporary verification artifacts are private, access-controlled evidence. The retention and deletion workflow must be implemented and verified before production use.

## Reference design

The student examination screen follows the supplied Elrazi University reference: university identity and campus imagery, student identity card, countdown timer, question progress, search/navigation, large question panel with a watermark, selectable answers and previous/next controls. The submitted example student is treated as placeholder content only.

## Academic rules captured so far

- Standard examination: 200 questions.
- Default duration: 120 minutes (exam-specific duration remains configurable).
- Each correct answer: 0.5 marks; incorrect and unanswered answers: 0 marks; no negative marking.
- Question options: four or five.
- The exam author may choose a fixed set or random selection from approved questions.
- Question order and option order are independently configurable.
- Students may view only their own graded results after an authorized university staff member formally publishes them. Unpublished results remain private; publication is allowed only after the examination is closed and all valid attempts are graded.
- Academic records are grouped by academic year (1st–5th).
- Attempt limits and administrative result-review permissions are configured by authorized administrators.

## Staff roles and account provisioning

The default exam role catalog contains Question Author, Question Reviewer, Examination Coordinator, Examination Invigilator, Results Reviewer, Results Approver, Identity Reviewer, Student Directory Reader and Audit Reader. These are permission bundles only; migrations never assign a role to a person.

Staff account provisioning requires both `staff.manage` and `staff.roles.manage` at the same scope. The initial role must be non-protected and contain only permissions already held by the provisioning administrator at that scope. A random temporary credential is displayed once after the staff record, local identity, role assignment and audit event commit together. Only its Argon2id hash is stored. The new staff member must change the password and complete TOTP MFA before operational access. Credential delivery is a separate verified university process; the platform does not send email.

## Security principles

- Student enrollment is self-service but grants no exam access until university approval.
- Student and administrator identities are separate.
- Student clients never receive answer keys, explanations, unpublished marks, other students' marks or result analytics. A student may receive only their own graded result rows after the university's explicit result-publication action.
- The server is authoritative for identity approval, academic eligibility, attempt limits, deadlines, answer persistence and grading.
- Mutating actions are transactional, idempotent where applicable and audited.
- Production database access must be deny-by-default with row-level security and server-only access to sensitive records; the initial schema migration does not yet enable or define those policies.
- Private identity photos and documents are never placed in public assets.
- National identifiers and document numbers are stored as strings to preserve leading zeroes; sensitive values require encryption and protected duplicate-detection fingerprints.

## Project status

This repository contains both a static GitHub Pages demonstration and API-backed authenticated application components. The static public preview uses synthetic presentation data only. The authenticated student route is wired to the server-backed academic profile, eligible-exam and `RealExam` flows; the authenticated Control Center mounts the API-backed question bank, exam manager and private results panel. These integrations are implemented in code but are **not live services on GitHub Pages**.

No production API origin, university PostgreSQL database, official student accounts, KMS keys, private evidence store or operational deployment has been provisioned and verified. Consequently, the public Pages site cannot authenticate real users, persist official attempts or process official results. Do not use it for real student identity data or live examinations.

Production activation requires a deployed protected API and PostgreSQL, verified administrator provisioning, production KMS, complete RLS and login-abuse controls, private evidence storage and deletion policy if identity documents are retained, deployment secrets, backup/restore verification, independent security review and a verified 20,000-concurrent-user load test.

## Development

Requires Node.js 20+ and npm.

```sh
npm install
npm run dev
```

Build and checks:

```sh
npm run build
npm run typecheck
npm run test
```

## Planned deployment

The target architecture is a stateless web application with PostgreSQL, server-side exam commands, private object storage and monitored background jobs. The final hosting provider and production secrets have not yet been configured.


### AWS KMS configuration

The API supports AWS KMS envelope encryption for staff TOTP secrets and keyed fingerprints. Configure two distinct customer-managed KMS keys:

- `ELRAZI_KMS_DATA_KEY_ID`: symmetric encryption key that permits `kms:GenerateDataKey` and `kms:Decrypt`.
- `ELRAZI_KMS_FINGERPRINT_KEY_ID`: HMAC_256 key that permits `kms:GenerateMac`.
- `AWS_REGION`: the region containing both keys.

The runtime uses the AWS SDK default credential provider chain. In production, prefer a workload IAM role with least-privilege access to only these two keys; do not create or commit long-lived access keys. The data-encryption key and fingerprint key must be different KMS keys. Bind key policies to the API workload role, restrict key administration separately, enable rotation where supported, and retain old key versions for decryption during rotation.

Production startup now fails closed when the AWS KMS settings are absent or incomplete. The final AWS region and hosting provider remain deployment decisions; keep the API and KMS keys geographically close and confirm university data-residency requirements before creating non-movable KMS keys. Initial staff MFA enrollment is implemented in PR #27; production KMS provisioning, verified account provisioning, IP-based pre-authentication throttling, and production readiness remain outstanding.

## Isolated synthetic demo workspace

A separate in-memory simulator supports synthetic student imports, identity review, question author/reviewer workflows, exam lifecycle, student attempts, grading, gated results, audited exports and reset. It refuses to run in production and requires explicit development-only flags. See [docs/demo-workspace.md](docs/demo-workspace.md). It is not connected to GitHub Pages or the live authenticated Control Center and must never receive real university data.

## Separation from other projects

This repository contains no Ultimate Medical accounts, subscription data, question bank, credentials, Firebase configuration or production secrets. Elrazi Digital Core remains a separate system; future integration must use an explicitly authorized API contract.


## Foundation status (implementation scaffold)

The repository now contains tested domain/service foundations for identity review, RBAC, eligibility, publication-gated student result retrieval, access-token authentication boundaries, and server-authoritative exam attempts (start, answer save, submit, and grading). The attempt snapshot retains correct-option keys on the server; the student-facing start response strips answer keys and explanations.

### Before a real pilot

This repository is not yet a production exam service. The following must be configured and verified before real student data or live exams are enabled:

1. Provision first-party local identity accounts only from verified university records; execute the one-time operator-controlled initial security administrator bootstrap, enforce password change and complete staff TOTP enrollment with production KMS.
2. Provision PostgreSQL, apply migrations in order, configure secrets, backups, monitoring, and private evidence storage.
3. Connect the protected API to the production PostgreSQL pool and least-privilege runtime role; finish pre-authentication IP throttling, production KMS configuration, login abuse alerts and operational monitoring.
4. Complete bulk question-bank import, production student/admin screens, and verified academic data import.
5. Complete secure document capture/OCR/liveness provider integration, human review UI, verified deletion worker, and retention policy.
6. Run security review, accessibility/device tests, recovery tests, and load tests at the target concurrency before launch.

The first security administrator is created only through the one-time operator procedure in `docs/security/postgresql-role-provisioning.md`; no public HTTP bootstrap route exists.\n\nThe included API health endpoint is a scaffold. Database connectivity, authentication-provider verification, document storage, and production deployment are not claimed to be active. Demo UI data is not an official record.


### Database migration order

For a fresh PostgreSQL database, review and apply the SQL files in this order:

1. `docs/architecture/001-core-schema.sql`
2. `docs/architecture/002-integrity-and-history.sql`
3. `docs/architecture/003-authentication.sql`
4. `docs/architecture/004-attempt-hardening.sql`
5. `docs/architecture/005-question-provenance.sql`
6. `docs/architecture/006-encrypted-import-staging.sql`
7. `docs/architecture/007-identity-field-encryption.sql`
8. `docs/architecture/008-data-import-permissions.sql`
9. `docs/architecture/009-keyed-import-fingerprints.sql`
10. `docs/architecture/010-import-review-approval.sql`
11. `docs/architecture/011-demo-data-provenance.sql`
12. `docs/architecture/012-programme-specializations-and-curricula.sql`
13. `docs/architecture/013-student-registration-and-lifecycle.sql`
14. `docs/architecture/014-admin-only-results.sql`
15. `docs/architecture/015-transaction-context-functions.sql`
16. `docs/architecture/016-idempotency-actor-rls.sql`
17. `docs/architecture/017-question-bank-version-history.sql`
18. `docs/architecture/018-api-rate-limit-buckets.sql`
19. `docs/architecture/019-rate-limit-actor-rls.sql`
20. `docs/architecture/020-rate-limit-maintenance-function.sql`
21. `docs/architecture/021-local-university-identity.sql`
22. `docs/architecture/022-identity-mfa-challenges.sql`
23. `docs/architecture/023-exam-close-and-result-publication-permissions.sql`
24. `docs/architecture/024-question-bank-bulk-import.sql`
25. `docs/architecture/025-student-lifecycle-management-permission.sql`
26. `docs/architecture/026-staff-directory-permission.sql`
27. `docs/architecture/027-staff-mfa-enrollment-session.sql`
28. `docs/architecture/028-staff-account-management-permissions.sql`
29. `docs/architecture/029-security-admin-bootstrap.sql`

All 30 repository migrations are part of the ordered schema history. They have not been applied to a live university database. Back up and test the complete sequence in a disposable PostgreSQL staging database first; verify the migration checksums and runtime-role grants before any production application. The database host, credentials, AWS KMS keys and private object storage still require protected deployment provisioning.

### Implemented service boundaries

- Student portal: authenticated academic profile and available-exam queries.
- Question bank: validated 4–5 option drafts, mandatory source reference, duplicate fingerprint warning, separate submit/review and no self-approval.
- Examination setup: scoped exam creation, 200-question rule, fixed/random pool validation, activation only after an approved question pool exists.
- Attempt lifecycle: server-held immutable question snapshot, optional question/option randomization, owner/deadline checks, transactional answer autosave/idempotency, submit and server-side grading.
- API routing: protected route adapters and an explicit composition root; the default local API remains a health-check scaffold until real services are configured.

- Deadline worker: batches expired in-progress attempts with `FOR UPDATE SKIP LOCKED`, auto-submits them, then grades from the server-held snapshot. It must run as a single elected worker process in production; the repository does not start it automatically.


### Frontend foundation (current increment)

- Responsive Student Portal screens: overview, assigned examinations and notifications.
- Responsive Elrazi Control Center modules: overview, students, academic structure, identity review, question bank, examinations, private result review, staff/roles, audit log and settings.
- Local preview forms for student records, sourced MCQ drafts (4–5 options, answer key and explanation), and examination drafts (fixed/random pool, attempt limit and independent question/option randomization).
- Examination interface preview with answer selection, question navigation, review flags and a visible countdown.
- Typed API client in `src/lib/api.ts` for student and administrator endpoints. The server now has first-party cookie-session login/session/logout/password routes; the desktop-first sign-in, forced-password-change and mandatory staff MFA-enrollment screens now use the cookie-session client; visual browser review and full production account lifecycle remain outstanding.
- Every preview is explicitly marked as demonstration data. Preview actions do not create official student records, verify identity, submit official answers or publish real results.

Frontend workflow and production connection requirements: [docs/frontend-workflows.md](docs/frontend-workflows.md).


### PostgreSQL connection and migrations

The repository includes a bounded PostgreSQL pool, a readiness probe that verifies `SELECT 1`, and an ordered checksum-verified migration runner.

Configure `DATABASE_URL` in a protected server environment, review the SQL files, then run:

```sh
npm run db:migrate
```

The migration runner uses a PostgreSQL advisory lock and records migration checksums in `schema_migrations`. It does not seed university student records. Never run migrations against a production database before testing on a disposable staging database and taking a verified backup. The regular `npm run start:api` command remains unavailable for production until the protected API deployment, production database role/grants, KMS keys, approved local identity accounts and operational secrets are configured.


### API composition and identity review

`server/system.mjs` composes the PostgreSQL repositories and protected services around first-party Elrazi identity accounts. The API exposes local login, session, logout and forced-password-change routes. Browser sessions use opaque server-side token digests, HttpOnly session cookies, a readable CSRF cookie, origin checks, CSRF validation, idle/absolute expiry and revocation. Staff sign-in fails closed until the production KMS-backed TOTP encryption adapter and verified staff accounts are configured. Mandatory MFA enrollment UI/API is implemented; production account provisioning, full staff lifecycle UI, recovery-code rotation/lost-device recovery and pre-authentication IP throttling remain incomplete. No demo verifier or bypass login is included.

Identity review decisions are exposed at `POST /v1/admin/identity-cases/{caseId}/decision`. The reviewer identity and academic scope are derived server-side; unlinked cases require university-wide reviewer permission.


### Future university data transfer

- The encrypted import-staging schema is in migration 006. Source rows are designed to be stored as application-encrypted ciphertext only; plaintext personal data must not be written to staging or logs.
- The first normalized-row validator and permission-gated import service cover academic structure, students, course registrations and sourced MCQs. It preserves student identifiers as strings, encrypts every row through an injected encryption provider before repository persistence, stores keyed row fingerprints, and reports field codes without echoing source values. The KMS adapter and upload/approval/commit routes are not yet configured.
- The import and cutover procedure is documented in [docs/data-import-runbook.md](docs/data-import-runbook.md). The university's official spreadsheet headers and academic hierarchy must be mapped before any real import.
- A fictitious academic reference dataset is available only for a dedicated database whose name includes a `demo` segment. After migrations, run `npm run db:seed:demo` only with `ELRAZI_ENV=development` and `ELRAZI_DEMO_SEED_CONFIRM=CONFIRM_DEMO_ONLY`. The seed runner checks the actual database name and creates no real student, identity or staff records. For reset, recreate the disposable demo database.
- No real student data has been loaded and no live database has been configured.


## 2026 reference architecture and quality standard

The product and engineering direction is documented in [Elrazi 2026 Reference Architecture](docs/architecture/ELRAZI-2026-REFERENCE-ARCHITECTURE.md). It consolidates the lessons to adopt from Inspera Assessment, TAO Testing and Moodle Quiz into Elrazi-specific workflows, role separation, question governance, exam lifecycle, security boundaries, capacity testing and staged delivery gates.

The shared UI stylesheet now includes the initial Elrazi design tokens and accessibility foundations (visible keyboard focus, reduced-motion handling and forced-colors support). This is a foundation for incremental component-level adoption, not a claim that every screen is already WCAG 2.2 AA compliant.
