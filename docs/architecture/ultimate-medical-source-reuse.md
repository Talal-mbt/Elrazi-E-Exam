# Ultimate Medical source archive — reuse assessment for Elrazi E-Exam

**Status:** source archive inspected; integration plan recorded. This document does not claim that source modules have already been ported or deployed.

## Executive finding

The uploaded `ultimate-medical.zip` is a substantial source-code archive, not merely an APK. It contains 588 archive entries, including a dedicated Elrazi implementation: student examination routes, a live examination component, an Elrazi Control Center route tree, server-side functions, database migrations, and automated tests. This is a much stronger reuse source than the APK.

The archive must not be copied wholesale. It is an Ultimate Medical/Lovable application built around TanStack Start, Supabase and Drizzle. The current Elrazi E-Exam repository uses Vite + React on the client and a separate Node/PostgreSQL API. The safest approach is to port the exam domain behaviour and selected UI patterns into the existing Elrazi architecture, adapting every server and database boundary.

## Source areas worth reusing

| Source archive path | Reusable value | Adaptation required |
|---|---|---|
| `src/components/elrazy/examination.tsx` | Student exam flow: briefing, question navigation, answer selection, review flags, timer, save feedback, submission confirmation | Rebuild against the existing Elrazi E-Exam API and current UI stack; do not import TanStack hooks directly |
| `src/lib/elrazy/outbox.ts` | Encrypted local pending-answer queue, retry/idempotency support, deadline helpers | Review crypto/storage assumptions and adapt to the current attempt API and its version contract |
| `src/lib/elrazy/portal.server.ts`, `portal.functions.ts`, `queries.ts` | Student session, exam eligibility, attempt read/start/save/submit flow | Port domain rules only; retain the current repository's authentication and repository boundaries |
| `src/components/elrazy/control-shell.tsx`, `control-module.tsx`, `control-form.tsx`, `control-import.tsx` | Admin shell, module patterns, forms and controlled imports | Rebuild/adapt to current admin UI; retain exam-only modules and current API contracts |
| `src/lib/elrazy/control.server.ts`, `control.functions.ts`, `admin-auth.server.ts`, `admin-shared.ts` | Permission checks, MFA/session design, scoped operations and audit patterns | Security review and port to current server-side RBAC; never trust UI-only permission hiding |
| `src/routes/elrazy-control/*` | Existing admin module coverage: exams, questions, students, results, approvals, monitoring, roles, audit, settings and scheduling | Keep only functions needed to administer examinations and exam eligibility |
| `drizzle/migrations/0029–0038_*.sql` | Prior Elrazi schema ideas for students, subjects, enrollments, exams, attempts, results, admin roles, MFA and audit | Do not apply these migrations directly: they target a different Supabase schema and table naming model. Map the required constraints to the current PostgreSQL schema |
| `src/test/elrazy-*.test.ts` | Test cases for eligibility, attempts, access, identity, publication and offline queues | Translate the important invariants into the current Vitest/API test suite |

## Confirmed design behaviours in the source

- Student examination page is under `/elrazy/exam/$examId`; the archive has a separate student portal and a separate `/elrazy-control/` administration route tree.
- The exam UI describes 200 questions, a 120-minute default, 0.5 marks per correct answer and no negative marking.
- Exam attempts are designed around server-authoritative time, answer acknowledgement, version checking, idempotent writes, deadline enforcement and immutable attempt snapshots.
- The server is intended to withhold answer keys and unpublished scores from the student client.
- The source archive had a student publication workflow, but Elrazi E-Exam deliberately does not adopt it: results are admin-only after closure and grading.
- The archive includes independent administrator authentication with MFA, scoped permissions and audit logging.
- The documentation explicitly says load capacity (2,000–3,000 concurrent sessions) and production device flows were not yet verified. These must remain acceptance tests, not assumed guarantees.

## Scope filter for this project

Elrazi E-Exam is an examination platform only. Reuse must stay within that boundary.

**Keep/adapt:**
- student exam sign-in and exam eligibility mapping;
- lightweight faculty/program/year/semester/course/batch metadata only where required to assign an exam;
- question authoring, review and approval;
- exam scheduling, configuration and delivery;
- attempt timing, autosave, resume, submission and grading;
- private administrator result review and reports;
- staff accounts, roles, MFA, scoped permissions, audit and operational monitoring.

**Do not import as product scope:**
- general university ERP, admissions, full student information system or general academic-record management;
- Ultimate Medical subscription, payment, WhatsApp activation, medical learning, medical QBank or unrelated chat/community features;
- transcript or other non-examination services unless separately requested;
- document OCR, face matching, liveness or biometric identity workflows as a default requirement. Any student identity verification used for exam access must be separately justified, minimized and approved.

The archive contains identity-capture modules and transcript/subject pages. Their presence in the source is not authorization to add those features to this exam-only product.

## Important source inconsistencies and risks

1. `docs/elrazy/deployment-and-testing.md` begins by saying the Control Center is not implemented, but later sections describe a Control Center integration and the archive contains Control Center routes, components and server modules. Treat this as stale/inconsistent documentation; verify each workflow against code and tests before reuse.
2. The source uses Supabase service-role functions and Supabase storage/RLS. The current repository uses its own Node/PostgreSQL service. Do not copy privileged keys, session cookies, storage policies or database functions unchanged.
3. The source's academic grouping tables are not a reason to build a university ERP. Retain only the minimum exam-assignment metadata.
4. The source contains an `.env` file and project-specific Firebase configuration. These files are excluded from reuse. Never copy secrets or project identifiers into Elrazi E-Exam. If the archive was distributed beyond trusted recipients, rotate any credentials that may have been present in it.
5. UI claims such as anti-screenshot protection or guaranteed prevention of app switching must not be inferred from this archive; client-side controls cannot guarantee those outcomes.
6. No production database, production student records, real university QA account, physical-device certification or load-test result is established merely by the source archive.

## Recommended porting sequence

1. **Baseline and compatibility:** map current Elrazi E-Exam routes, API contracts, database schema and test status against the source modules.
2. **Student exam experience:** port the examination screen behaviour and responsive layout, preserving the current repository's existing visual structure and Elrazi branding.
3. **Attempt reliability:** port/adapt encrypted local outbox, acknowledged autosave, retry/idempotency, resume and server-deadline handling; add regression tests.
4. **Question and exam administration:** adapt question review/approval, exam creation, fixed/random selection, order settings, scheduling and attempt limits.
5. **Results workflow:** expose result records only to authorized administrators after closure and complete grading; do not publish results to students.
6. **Control Center security:** implement server-enforced roles/scopes, MFA, session revocation and audit logs.
7. **Verification:** run unit/API/database tests, end-to-end student/admin flows, mobile device checks and a separately authorized load test.

## Explicit non-claims

- No source code from this archive has yet been merged into the Elrazi E-Exam repository by this assessment.
- The source archive has not been built or run in this environment.
- Its automated tests have not been executed here.
- The presence of source code does not establish production readiness or a capacity guarantee.


## Owner-confirmed implementation decisions (2026-12-05)

- The student exam screen must be the same **Real Exam** model found in the supplied application source, based on `src/components/elrazy/examination.tsx` and its encrypted outbox/retry flow. Port and adapt the behaviour; do not copy unrelated Ultimate Medical features.
- The question bank is created and maintained from inside Elrazi Control Center. Staff can manually add questions, including four/five options, one correct option, explanation and source reference. Questions pass through draft, independent review and approval before use. Bulk import can follow later.
- The question bank is not supplied as a fixed bundled bank. The owner will add the actual question content later through the application.
- Results are strictly private to authorized administrators. Students must never receive scores, grades, answer keys, explanations or result analytics. The Control Center may show results only after the exam has ended and all non-voided attempts are finalized and graded.
- Do not implement student result publication or a student-visible "My Results" feature unless the owner explicitly changes this decision later.
