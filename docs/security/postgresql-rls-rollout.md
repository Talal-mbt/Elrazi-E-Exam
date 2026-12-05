# PostgreSQL least-privilege and RLS rollout plan

Status: design gate; **not enabled**. This document deliberately does not apply roles or policies. The current repositories contain both direct `pool.query()` calls and multi-statement `pool.connect()` transactions, so enabling RLS before transaction-context propagation would either break valid requests or tempt unsafe permissive policies.

## Security invariants

1. Runtime API credentials are neither schema owner nor superuser and cannot `BYPASSRLS`.
2. Schema migration credentials are separate from runtime credentials and are not available to the running API.
3. Every protected request runs its repository work in a transaction on one checked-out connection.
4. At transaction start, the server sets transaction-local context with parameterized `set_config(..., true)`: actor type, actor UUID, verified staff college/department UUID arrays, and an explicit global-staff-assignment flag. Values come only from the authenticated local principal, never request JSON or unverified token role claims.
5. Missing, malformed, or unknown context means deny. Never use session-level `SET` for user identity on pooled connections.
6. Student context can access only that student's own profile, eligibility, attempt, answer, and receipt data. Student context cannot read question answer keys, explanations, grading fields, admin results, identity evidence, staff records, or audit history.
7. Staff access remains constrained by server-side RBAC and college/department scope. RLS is a second boundary, not a replacement for service authorization.
8. Background workers use a distinct narrowly granted database identity and explicit service context; no generic bypass role is exposed to HTTP handlers.

## Database role model (provision out-of-band)

Provision roles through the university DBA/managed PostgreSQL control plane, not an application migration that assumes CREATE ROLE privileges:

- `elrazi_schema_owner`: NOLOGIN, owns schema objects; never used by API.
- `elrazi_migrator`: LOGIN only in deployment pipeline; may assume the schema-owner role for reviewed migrations; credentials kept outside runtime.
- `elrazi_api`: LOGIN, NOINHERIT, no superuser, no createdb/createrole, no replication, no BYPASSRLS; receives only required schema usage, sequence usage, and table/function privileges.
- Separate worker identity only after worker jobs and their access patterns are specified.

Do not grant runtime role membership in schema owner or migrator. Revoke PUBLIC schema create privileges. Grant table privileges explicitly; do not use broad ALL TABLES grants.

## Table classification

| Data group | Tables | Intended policy boundary |
|---|---|---|
| Student-owned | `students`, `student_accounts`, `student_identity_profiles`, `student_academic_history`, `student_academic_events`, `course_registrations` | A student may read only their own allowed fields/rows; sensitive identity fields remain separately restricted. Staff requires scoped student permissions. |
| Exam participation | `exam_attempts`, `exam_answers`, `exam_attempt_events`, `api_idempotency_records` | Student owns only their attempt and answer rows; staff access requires exam monitoring/grading permission and scope. Idempotency rows are bound to actor type and ID. |
| Exam configuration | `examinations`, `examination_question_sets`, `course_offerings`, `courses`, `semesters`, `academic_years`, `cohorts`, `programmes`, `programme_curricula`, `programme_specializations`, `departments`, `colleges` | Student sees only exam metadata after eligibility checks; staff read/write requires assigned academic scope. No student access to private exam construction fields. |
| Question bank | `question_bank_questions` | Staff permissions govern draft/review/approval. Student role receives no direct table access; a dedicated safe exam projection omits keys, explanations, and provenance. |
| Identity review | `identity_enrollment_cases`, `identity_evidence`, `identity_review_events` | No student evidence-table access. Staff needs identity-case/evidence permissions and matching scope; every evidence read is audited. |
| Results and adjustments | `result_publications`, `result_adjustment_requests` and score/grade columns in `exam_attempts` | Admin-only after exam closure and complete grading; student has no direct result/grade access. Adjustment requester and approver must be different people. |
| Staff/security | `staff_accounts`, `staff_role_assignments`, `roles`, `permissions`, `role_permissions`, `audit_events` | Runtime reads only what authentication/authorization requires; no student access. Audit append/read permissions are separated. |
| Import staging | `data_import_batches`, `data_import_records`, `data_import_events` | Import manager and independent approver only; encrypted payloads are not exposed to ordinary staff or students. |
| Rate-limit controls | `api_rate_limit_buckets` | Actor UUID/type only; RLS restricts each actor to their own buckets. API role has select/insert/update only; expiry cleanup is a separate restricted maintenance function. |
| Demo metadata | `demo_dataset_registry` | Deployment/seed operator only; never treated as production identity source. |

## Required implementation sequence

1. [x] Inventory repository transaction patterns and introduce the first request-wide context executor. Repositories now share one checked-out connection per authenticated request; repository-local transactions are mapped to savepoints. This is covered by unit checks for context propagation and pool isolation. Continue inventorying background workers and pre-authentication paths before RLS enablement.
2. [x] Introduce a request-scoped transaction executor. Authentication lookup uses the pre-authentication pool path; after principal resolution, API and attempt services run in one transaction with transaction-local actor context. Existing repository-owned transactions are safely nested as savepoints.
3. [x] Add unit tests proving same-connection context, explicit staff scope, nested savepoints, rollback, and no context bleed to subsequent pool queries. [ ] Add PostgreSQL integration tests for simultaneous student/staff requests and unauthenticated pre-authentication behavior.
4. Create roles and grants in a disposable PostgreSQL environment. Verify API credentials cannot create/alter schema, bypass RLS, read protected tables without context, or assume migration/owner roles.
5. Add RLS policies table-by-table. Start with high-confidence ownership tables; add scope predicates using trusted assignment IDs. Test both USING and WITH CHECK paths.
6. Enable FORCE ROW LEVEL SECURITY only after ownership, grants, and every query path are proven under the non-owner API role. Keep a separately controlled maintenance path for migrations and restore.
7. Run positive and negative matrix tests: student A vs student B, staff college A vs college B, revoked staff assignment, inactive accounts, missing context, malformed context, admin-only results, answer-key secrecy, and concurrent pool reuse.
8. Only then mark RLS complete. A successful migration or a policy existing in the catalog is not proof of effective isolation.

## Implemented context and first RLS slice\n\n- `server/db/transaction-context.mjs` provides the contextual pool and `AsyncLocalStorage` transaction boundary.\n- Migration `015-transaction-context-functions.sql` adds actor and verified staff-scope accessors for subsequent RLS policies.
- Migration `016-idempotency-actor-rls.sql` enables actor-isolation RLS for `api_idempotency_records`.
- Migration `019-rate-limit-actor-rls.sql` enables actor-isolation RLS for `api_rate_limit_buckets`; rate-limit queries execute within the authenticated transaction context.
- Migration `020-rate-limit-maintenance-function.sql` adds a narrow SECURITY DEFINER cleanup function. It must be owned by the non-login schema owner and executable only by a separate maintenance identity. Other protected tables remain untouched until their access patterns and grants are verified.
- `server/db/rls-integration-check.mjs` tests both actor policies using a dedicated `NOBYPASSRLS` test role: own-row visibility, foreign-row write denial, missing-context denial, actor-type isolation, rate-limit quotas, and the restricted expiry-cleanup function. CI runs this after the synthetic database seed.\n- Authenticated API and exam-attempt routes use this context.\n- CI run 394 (latest verified at last check) passed web checks; the synthetic database job was still running when inspected.\n\n## Current blockers

- Background workers and any non-HTTP repository entry points still need explicit service context before RLS can be enabled on the tables they touch.
- The university OIDC issuer/audience and managed MFA configuration have not been selected.
- No production database or DBA-provisioned runtime/migrator roles are connected.

## Release rule

Do not load real student records or run a live examination until the runtime role, transaction context, RLS matrix, backup/restore, and staging penetration checks have passed. This plan is a design artifact, not evidence that RLS is active.
