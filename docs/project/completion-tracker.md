# Elrazi E-Exam — Completion Tracker

Last reviewed: 2026-12-06
Baseline: `main` at commit `a23bc7fa` after PR #37 added the operator-controlled initial security administrator bootstrap. The project remains a static preview plus backend implementation scaffold, not a production deployment.

This tracker records implementation evidence, not aspirations. A phase is not complete until code, automated checks and the required deployment verification exist.

## Scope guard

This is an examination platform. Academic data is limited to identity linkage and exam eligibility/grouping (Human Medicine, five years, two semesters/year; internship is outside the university). Do not build a general-purpose SIS/ERP. Remaining academic details and official course lists will be entered later through authorized system configuration.


## Latest delivery evidence — 2026-12-06

- [x] Phase 16.1 merged as PR #33: permission-bounded assignable staff-role catalog; elevated or unheld permissions are excluded from the assignable list.
- [x] Phase 17 merged as PR #34: transactional, scoped staff-role assignment and revocation; prevents self-escalation, out-of-scope grants and granting permissions the actor does not hold; grants/revocations are audited in the same transaction.
- [x] Phase 18 merged as PR #35: PostgreSQL integration checks verify persisted scope, effective permissions, denials, soft revocation and atomic audit rollback.
- [x] Latest `main` commit: `40ab2402d6fe2cc4ffaf65f100f07d2fd1f84f587dfe5ba58fe1624dbd39122a`; latest CI run [47625681161](https://github.com/Talal-mbt/Elrazi-E-Exam/actions/runs/47625681161) and Pages deployment [47625681194](https://github.com/Talal-mbt/Elrazi-E-Exam/actions/runs/47625681194) both succeeded.
- [ ] These runs validate repository checks, a disposable PostgreSQL 17 database and a static Pages artifact only; they do not verify production API hosting, live university records, production KMS or the 20,000-user capacity target.
- [x] PR #37 merged: migration 029 adds the protected global security-administrator role and immutable bootstrap state; the interactive operator-only bootstrap command enforces single use, forced password change, mandatory TOTP and atomic audit. Its corrected CI run [47627027889](https://github.com/Talal-mbt/Elrazi-E-Exam/actions/runs/47627027889), main CI [47627110505](https://github.com/Talal-mbt/Elrazi-E-Exam/actions/runs/47627110505), and Pages deployment [47627110495](https://github.com/Talal-mbt/Elrazi-E-Exam/actions/runs/47627110495) passed.
- [ ] PR #38 proposes migration 030 with nine non-privileged default exam roles and adds scoped staff account provisioning, a one-time temporary credential UI and PostgreSQL rollback tests; do not treat it as merged until all checks pass.
- [x] PR #36 aligned student results to formal publication, corrected the cookie-session/CSRF API contract and added automated contract-drift regression checks. Its CI run [47626451588](https://github.com/Talal-mbt/Elrazi-E-Exam/actions/runs/47626451588) passed; merge commit `3dbe4f95` deployed to Pages in run [47626532046](https://github.com/Talal-mbt/Elrazi-E-Exam/actions/runs/47626532046).

- [x] Phase 12 merged as PR #27: restricted staff MFA enrollment sessions, KMS-encrypted pending TOTP secret, short-lived hashed challenge, one-time recovery codes, atomic promotion to MFA, audit events, API routes and enrollment UI.
- [x] CI run [47618505569](https://github.com/Talal-mbt/Elrazi-E-Exam/actions/runs/47618505569) passed typecheck, unit/API tests, frontend build, GitHub Pages build verification, PostgreSQL migrations, synthetic seed, 12,000-student database checks and actor-scoped RLS integration.
- [ ] Production KMS keys, live university database, protected hosting, account provisioning from verified records, full staff management UI, recovery-code rotation/self-service recovery and real load testing remain deployment/acceptance tasks.

- [x] Added exam-setup controls for administrator-configured attempt limits (1–10) and independent question/option order randomization; server validation tests cover the selected policy values.


- [x] Added the 2026 reference architecture covering Inspera/TAO/Moodle-inspired workflows, role separation, question lifecycle, exam readiness, security boundaries, capacity verification and phased acceptance gates: `docs/architecture/ELRAZI-2026-REFERENCE-ARCHITECTURE.md`.
- [x] Added shared UI design tokens and baseline keyboard-focus, reduced-motion and forced-colors support in `src/styles.css`. This is a foundation; component-by-component WCAG 2.2 AA verification remains open.
- [x] Updated the preview navigation label to **EXAMINATION OPERATIONS** to reinforce the exam-only product boundary.
- [x] CI passed at commit `cfcb0f2` (workflow run [47568729473](https://github.com/Talal-mbt/Elrazi-E-Exam/actions/runs/47568729473)).
- [x] GitHub Pages preview build/deployment passed at commit `cfcb0f2` (workflow run [47568721669](https://github.com/Talal-mbt/Elrazi-E-Exam/actions/runs/47568721669)).
- [ ] These checks verify static build and automated repository tests only. They do not verify production OIDC, live database connectivity, private storage, real student accounts, or concurrent exam delivery.

## Current verified baseline

- [x] Latest prior CI run at commit `003c1de` completed successfully.
- [x] Student result access is restricted to `/v1/me/results`, returns only the authenticated student's own graded rows, and requires an active publication record created through the separately authorized and audited staff publication action.
- [x] Question-bank list/create service routes exist and require server-side permissions.
- [x] Security baseline and source-reuse assessment are documented.
- [x] Restrictive security response-header helper added for API, attempt and health responses: CSP default-deny, anti-framing, nosniff, no-referrer, restrictive Permissions-Policy, same-origin resource policy, no-store; HSTS is emitted only when `NODE_ENV=production`.
- [x] Run 371 at commit `65fd72a`: both `web-checks` and `demo-database-check` completed successfully, including migrations, synthetic seed, and 12,000-student database verification.
- [x] Run 375 for the staff-MFA implementation completed successfully: web checks, typecheck, unit/API tests, build, migrations, synthetic seed, and 12,000-student database verification all passed.

## Synthetic demo implementation — 2026-12-05

- [x] Added a separate in-memory demo workflow simulator; it refuses production mode and requires explicit `ELRAZI_DEMO_MODE=true` plus `ELRAZI_DEMO_SEED_CONFIRM=CONFIRM_DEMO_ONLY`.
- [x] Added role-scoped demo actors for administrator, reviewer, author, invigilator and student workflows. The simulator is separate from production PostgreSQL, identity accounts, sessions, KMS and import storage.
- [x] Added synthetic student staging/validation/commit, identity review, question authoring and independent approval, exam creation/publish/close, student attempt/answer/submit, server-side demo grading, post-close results, audited CSV export and demo reset.
- [x] Student exam payloads omit answer keys and explanations; results require exam closure, complete grading, and explicit one-time administrator approval.
- [x] Added invigilator-only read-only exam monitoring, attempt deadline auto-submission, and expanded tests for authorization, result approval, and expiry.
- [x] Added an end-to-end Node test suite and included `npm run test:demo-workspace` in CI.
- [x] Documented safety gates and later cutover in `docs/demo-workspace.md` and README.
- [ ] The simulator is not yet mounted as a browser-facing demo API or authenticated Control Center data source. GitHub Pages remains static-only; this server module must not be exposed publicly.
- [ ] A trusted demo-actor provisioning/authentication endpoint and browser UI integration remain to be implemented before this simulator can be used interactively from the website.

## Phase 1 — Security and technical foundation

- [x] Document threat model and security baseline.
- [x] Apply restrictive HTTP response headers to the main API and exam-attempt responses.
- [x] Verify CI for the security-header changes: web checks and synthetic 12,000-student PostgreSQL migration/seed checks passed at run 371 (commit `65fd72a`).
- [x] Select first-party Elrazi local identity accounts as the active authentication path; OIDC verifier utilities are not used by the current composition. Production account provisioning remains gated.
- [x] Enforce administrator TOTP MFA at the local authentication boundary; reject un-enrolled staff accounts, replayed TOTP steps and reused recovery codes.
- [x] Implement mandatory staff TOTP enrollment with a restricted pre-MFA session, KMS-encrypted pending secret, time-limited hashed challenge, server-side OTP verification, atomic MFA activation, one-time recovery-code generation, and audit events. Enrollment UI and API are merged in PR #27; CI run 47618505569 passed.
- [ ] Implement recovery-code rotation, lost-device recovery, and self-service MFA reset with secure re-authentication and administrative audit controls.
- [x] Implement opaque revocable cookie sessions with CSRF validation, idle/absolute expiry and password-change revocation; complete restricted-role PostgreSQL integration tests.
- [x] Add exact API Host and browser Origin allowlists, plus Fetch Metadata cross-site write rejection. Production requires `API_ALLOWED_HOSTS` and `API_ALLOWED_ORIGINS`; CI run 472 passed web and PostgreSQL checks.
- [x] Document the least-privilege PostgreSQL role model, table classification, and staged RLS rollout gates in `docs/security/postgresql-rls-rollout.md`.
- [x] Add request-wide transaction-scoped actor context using one checked-out connection and transaction-local PostgreSQL settings; route student, staff, question-bank, examination, results, identity and attempt service work through it.
- [x] Adapt repository-local transactions to nested savepoints so repositories cannot commit the outer request transaction.
- [x] Add unit checks for same-connection context, staff scope, nested savepoints, rollback, pool context isolation and malformed principal rejection.
- [x] Add migration 015 with safe actor/scope accessor functions for future RLS policies.
- [x] Verify CI for transaction context and migration 015: run 394 passed both web and PostgreSQL synthetic-database jobs.
- [x] Verify authenticated route transaction-context wiring and route tests: run 397 passed both web and PostgreSQL synthetic-database jobs.
- [x] Require separate `API_DATABASE_URL` and `MIGRATION_DATABASE_URL` credentials in production API and migration processes; development/CI may use `DATABASE_URL`.
- [x] Add a production DBA role-provisioning runbook and require separate `API_DATABASE_URL`, `MIGRATION_DATABASE_URL`, and `MIGRATION_SCHEMA_OWNER_ROLE` in production API/migration processes.


- [x] Enable actor-isolation RLS on `api_idempotency_records` in migration 016 and verify own-row visibility, foreign-row write denial, missing-context denial, and actor-type isolation using a dedicated non-bypass PostgreSQL role in CI run 409.
- [x] Enable actor-isolation RLS on `api_rate_limit_buckets` in migration 019; run 502 passed non-bypass role integration for rate-limit RLS writes.
- [x] Verify actor-scoped rate-limit row visibility with a non-bypass role in CI run 507.
- [ ] Complete PostgreSQL RLS across every other protected table, including student-owned records, attempts/answers, identity evidence, questions and results. Do not enable FORCE RLS until every repository and worker query uses the required context and the full isolation matrix passes.
- [x] Add the AWS KMS adapter and AES-256-GCM envelope-provider wiring in the API composition; production startup fails closed when region or either separate key identifier is missing. The adapter has mocked command-mapping coverage.
- [ ] Provision and verify real AWS KMS symmetric encryption and HMAC keys, least-privilege IAM/workload identity, key policies, rotation/retention, and a live encrypt/decrypt/fingerprint smoke test in a protected environment; do not reuse Ultimate Medical keys.
- [x] Add shared PostgreSQL per-actor fixed-window quotas for exam start/answer/submit/grading and administrative routes, with `429` and `Retry-After`; PostgreSQL integration verified in CI run 488.
- [x] Protect rate-limit buckets with actor-scoped RLS and execute rate-limit writes inside the authenticated transaction context; non-bypass PostgreSQL integration passed in CI run 502.
- [x] Add a restricted SECURITY DEFINER cleanup function for expired rate-limit buckets, intended only for a separate maintenance identity; CI migration checks passed in run 509.
- [ ] Add unauthenticated login/MFA throttling at the selected identity provider or gateway, import-specific quotas, abuse alerts, and secret scanning.
- [ ] Add production TLS/HSTS, trusted-host/origin policy and deployment configuration.
- [ ] Perform independent security review and penetration testing before real data.

## Phase 2 — Question Bank

- [x] Server-side question draft creation and permission checks.
- [x] Server-side question listing and permission checks.
- [ ] Connect the Control Center UI to authenticated APIs (current forms are preview-only).
- [x] Add server-side draft editing restricted to the original author, immutable question version snapshots, independent approval versioning, and authorized retirement with audit history. CI run 430 passed web, API, migration, and PostgreSQL demo-database checks.
- [x] Build a responsive API-backed `AdminQuestionBank` component for create, list, edit, submit, approve, and retire workflows.
- [ ] Mount the API-backed question-bank component in the authenticated Control Center, wire the selected course ID and complete live role/permission tests.
- [ ] Add bulk import with safe staging, validation, duplicate handling and rollback.
- [ ] Add search, filters, pagination and export permissions.
- [ ] Ensure student payloads never contain correct keys, explanations or private source metadata.

## Phase 3 — Real Exam engine

- [x] Add a separate Elrazi `RealExam` React component using the server attempt APIs; preserve answer-key secrecy and keep the student receipt free of grades/results. The component is not yet mounted in the preview-only Student Portal because production OIDC login is not configured.
- [x] Implement the 200-question exam layout and 4–5 options per question (the server enforces a 200-question draft and validates 4–5 options; the client renders the server-provided set).
- [x] Enforce server-authoritative exam deadlines with a 120-minute default; the client uses the server timestamp offset and the server/worker controls closure.
- [x] Implement previous/next navigation, question navigator, and review flags.
- [x] Implement server-acknowledged autosave with idempotency keys and bounded retries; allow review-flag saves without an answer selection.
- [x] Restore previously acknowledged answers/flags on attempt resume and return authoritative server time for countdown offset.
- [ ] Add encrypted offline outbox persistence and version-conflict recovery; current UI retains failed pending saves only in memory.
- [x] Implement server-backed reload/resume of existing active attempts and restore saved answers.
- [ ] Define and enforce multi-device/session rules under the active first-party local identity and cookie-session model; no OIDC provider is selected or connected.
- [x] Add final confirmation, server submission lock, and student receipt-only completion screen in the new component.
- [ ] Mount the real exam component into the authenticated student route and verify no student route, cache, export or notification exposes results.
- [x] Keep answer keys and grading logic server-side; attempt-start responses strip correct keys and explanations, and the student completion response contains only a submission receipt.

## Phase 4 — Student eligibility and exam administration

- [ ] Complete approved student sign-in and verified student-account linking.
- [ ] Add Human Medicine academic metadata configuration (five years, two semesters; internship excluded).
- [ ] Add official course list later when supplied; do not block the platform on it.
- [ ] Complete student/course/cohort exam eligibility checks.
- [x] Exam creation now exposes configurable attempt limits and independent question/option randomization; server-side validation enforces 1–10 attempts. Full exam edit/close and operational controls remain open.
- [ ] Add live exam monitoring and operational incident controls.

## Phase 5 — Marking and private results

- [x] Remove student result route from the current API design.
- [x] Add admin result read gate after exam closure and complete grading.
- [ ] Complete admin-only results UI and scoped permissions.
- [ ] Verify no student result leaks through notifications, caches, exports, client bundles, logs or alternate routes.
- [ ] Add audited exports and adjustment workflow with separation of duties.
- [ ] Confirm marking scale and grading bands with the university before official use.

## Phase 6 — Release readiness

- [ ] Connect the real PostgreSQL database in a protected staging environment.
- [ ] Apply migrations only after disposable-database tests and verified backups.
- [ ] Configure private object storage only if identity evidence capture is retained in scope; otherwise do not collect documents.
- [ ] Complete automated authorization matrix, RLS, IDOR/BOLA, injection, XSS, CSRF, rate-limit and cache-leak tests.
- [ ] Test browsers and real Android/iOS devices.
- [ ] Run 20,000-concurrent-user load tests in isolated staging; tune DB pool, queues and autosave throughput.
- [ ] Test backup restore, key rotation, incident response and disaster recovery.
- [ ] Deploy with monitoring, alerting, operational ownership and rollback plan.

## Deferred user inputs

Ask the user only when the relevant stage is ready:
- Official Human Medicine course/subject list and semester mapping.
- Official student identifier source and verified university account-provisioning authority.
- Exam-specific settings that differ from defaults.
- Final grading/grade-band approval.
- Official branding assets and production hosting/domain details.
- Whether any identity-document collection is actually required for the exam platform.

## Non-production warning

The repository currently contains demo/preview UI and service foundations. It is not approved for real student identity data or live exams until the applicable security, authentication, database, deployment and load-test items above are completed and independently verified.


## Multi-page navigation delivery — 2026-12-05

- [x] Replaced the preview's query-only section switching with explicit deep-link routes using hash URLs, compatible with GitHub Pages static hosting (no server rewrite required).
- [x] Added distinct routes for the student dashboard, examinations and notifications; every Control Center module now has its own route; the examination preview has its own route.
- [x] Added browser back/forward synchronization and retained compatibility with the previous `?view=` preview links.
- [x] Added route-map unit tests for all administrative modules, student pages, exam view and legacy links.
- [ ] Page-level navigation uses a shared React application shell; route-level extraction is partial. Production route acceptance requires configured local identity accounts and live backend verification.
- [ ] Continue extracting the large legacy preview component from `src/App.tsx` into route-level page components; this delivery establishes the route map and direct links but does not complete that structural extraction.


## Desktop website redesign — 2026-12-05

- [x] Shifted the primary information architecture to a full-width desktop university website: persistent 286–310px Control Center sidebar, expanded workspace canvas, larger tables, metrics and page spacing on desktop.
- [x] Expanded the student portal and exam workspace for wide desktop displays while retaining smaller-screen fallbacks.
- [x] Removed the web-app manifest link from the document shell; this project is presented as a website, not an install-first mobile app.
- [ ] Visual browser review at common desktop widths (1366px, 1440px and 1920px) remains required before design acceptance.
- [ ] The desktop-first CSS update does not by itself complete route-level component extraction or production authentication.


## Preview page extraction — 2026-12-05

- [x] Extracted the student demonstration portal into `src/preview/StudentPortalPreview.tsx`.
- [x] Extracted the examination demonstration screen into `src/preview/ExamPreview.tsx`.
- [x] Centralized shared preview-only brand, status and demo-warning primitives in `src/preview/PreviewPrimitives.tsx`.
- [x] Kept the preview pages explicitly separate from the API-backed student portal and authenticated admin modules; this extraction does not turn demo actions into official operations.
- [ ] Continue decomposing the large admin demonstration workspace and move each administrative route into focused page modules.
- [x] First-party local identity is wired into the active API composition; production account provisioning and staff MFA enrollment remain open.


## Staff directory read foundation — 2026-12-06

- [x] Added `staff.read` permission in migration 026 and registered it in the ordered migration runner.
- [x] Added a read-only staff directory API at `/v1/admin/staff`, with bounded search/pagination and active-account/MFA/role status summaries.
- [x] Directory results are restricted to staff sharing an explicitly authorized college/department scope; role names are filtered to the same visible scope.
- [x] Sensitive password hashes, MFA envelopes, recovery hashes and session digests are never selected or returned by the directory repository.
- [x] Added repository, service, route and composition checks; CI verification is pending in PR #26.
- [ ] Regular staff invitation/provisioning, recovery-code rotation, complete authenticated Staff & Roles UI and pre-authentication network throttling remain open. Initial security-administrator bootstrap is being implemented in the current protected operator-only phase.

## First-party local identity foundation — 2026-12-05

- [x] Added a PostgreSQL identity-account repository for the independent Elrazi login store, with account-state lookup, atomic failed-login lockout, login-success reset, one-time TOTP step acceptance, one-time recovery-code consumption, opaque session creation, idle/absolute expiry refresh, and revocation.
- [x] Added a local authentication service using the existing Argon2id password boundary and opaque SHA-256 session/CSRF digests.
- [x] Staff authentication fails closed unless an encrypted TOTP secret is enabled and decrypted through an injected KMS-backed envelope provider; TOTP replay and recovery-code reuse are rejected.
- [x] Added service-level tests for student login, unknown-identifier dummy Argon2 verification, failed-password handling, staff MFA/replay protection, one-time recovery codes and disabled accounts.
- [x] Wired local authentication into the API composition and HTTP routes: login, session inspection, logout and forced first-login password change.
- [x] Added HttpOnly opaque session cookies, readable CSRF cookies, same-origin/Origin checks, CSRF validation for writes, sliding idle expiry, absolute expiry, session revocation and cookie refresh on authenticated API activity.
- [x] Applied cookie-session authentication to the exam attempt routes as well as student/admin API routes; legacy bearer authentication remains available only for isolated compatibility tests.
- [x] Enforced a server-side password-change gate before a newly invited account can use student/admin/attempt APIs.
- [x] Added a desktop-first university sign-in page with student/staff identifier, password, TOTP and one-time recovery-code entry.
- [x] Added a forced first-login password-change page and connected it to the CSRF-protected endpoint.
- [x] The browser API client now restores the cookie session on page load, includes the CSRF header on writes, and supports sign-in/sign-out/session/password operations.
- [x] Role-aware routing keeps student accounts out of the Control Center and staff accounts out of the student portal; authenticated student and staff surfaces expose sign-out.
- [ ] Visual browser review of the new sign-in and password-change pages at desktop widths remains pending.
- [ ] Add staff MFA enrollment/recovery, provision real AWS KMS keys, add pre-authentication IP throttling, and run PostgreSQL identity/session integration tests under the restricted runtime role.
- [ ] Add authorized student/staff account provisioning and the one-time initial-super-administrator bootstrap procedure; no default credentials may be committed.
- [x] Replaced the active API composition with first-party local identity accounts; cookie/CSRF and password-change route tests pass. OIDC verifier utilities remain isolated and are not the active login path.


## Latest verification — demo workflows and documentation — 2026-12-05

- [x] CI run [47574259500](https://github.com/Talal-mbt/Elrazi-E-Exam/actions/runs/47574259500) passed on commit `48999fea4ce7e84a76b642b82fd56b6a2a0f344679d60872816843bb22cdde78`: typecheck, unit tests, API tests, expanded demo-workspace tests, production build, database migrations, synthetic 12,000-student verification and actor-scoped PostgreSQL RLS.
- [x] GitHub Pages Preview run [47574255398](https://github.com/Talal-mbt/Elrazi-E-Exam/actions/runs/47574255398) passed for the same commit.
- [x] Added demo invigilator monitoring, result-approval separation, deadline auto-submission and exam attempt-limit tests.
- [x] Updated stale OIDC references to match the active first-party local identity architecture.
- [ ] The remaining release blockers below are not simulated as production services; do not use real student data or run live exams until those gates are closed.

## Latest verification — 2026-12-05

- [x] CI run 47571700753 passed TypeScript checks, unit tests, API/auth route tests, production build, all database migrations, synthetic 12,000-student database verification and actor-scoped PostgreSQL RLS.
- [x] GitHub Pages Preview run 47571696259 completed successfully.
- [x] Current PR head `91dd765ede7e4a00c40d4659d0ea910941a57c6b5bf34b5e8ed8af61c0391e5f`: CI run [47573080269](https://github.com/Talal-mbt/Elrazi-E-Exam/actions/runs/47573080269) passed web checks, typecheck, unit/API tests, build, migrations, synthetic 12,000-student verification, and actor-scoped PostgreSQL RLS.
- [x] GitHub Pages Preview run [47573077451](https://github.com/Talal-mbt/Elrazi-E-Exam/actions/runs/47573077451) passed for the same head. Pages remains static-only; this does not validate API/KMS/production auth.
- [ ] Browser-based visual review of the desktop sign-in, password-change and authenticated portal layouts remains pending.
- [ ] GitHub Pages is a static preview only; the API, database, KMS and verified university identity records are not deployed there.


## Operational usability pass — 2026-12-06

- [x] Added recoverable student-portal loading failures, an explicit refresh action, and a retry path for the academic profile and eligible-exam list.
- [x] Added refresh/retry behavior to authenticated administration operations; stale errors clear on course changes, examination-list loading is explicit, and unavailable selectors are disabled while loading.
- [x] Verified the current application composition: authenticated staff routes mount the API-backed question bank, exam manager and private results panel; authenticated student sessions mount the server-backed RealExam component. These are code integrations, not proof of a reachable production API.
- [x] Kept the unauthenticated GitHub Pages preview separate from authenticated data. It does not receive a demo staff token, demo student token, or a trusted demo API actor.
- [ ] Configure a real API origin or same-origin reverse proxy. GitHub Pages serves only static assets and cannot host the API, PostgreSQL, session cookies or KMS.
- [ ] Add visible operational status and complete page workflows for Students, Academic Structure, Identity Review, Staff & Roles, Audit Log and Settings in the authenticated Control Center. These currently remain unavailable rather than being filled with fake records.
- [ ] Implement staff MFA enrollment and secure initial administrator provisioning; current staff login deliberately fails closed until MFA has been enrolled.
- [ ] Complete unauthenticated login/MFA throttling, remaining protected-table RLS, production storage/backup/monitoring, independent security review and 20,000-concurrent-user load tests.
- [ ] Verify the full end-to-end flows against a protected staging API and database on desktop and real mobile browsers. GitHub Actions builds and synthetic database checks are not a substitute for this acceptance test.

**Release decision:** The current public Pages site is a static demonstration/preview. Do not use it for official student identity, live examinations or result processing. Production readiness remains blocked until the deployment and security gates above are completed.


## Delivery reconciliation — 2026-12-06

- [x] Phase 5 merged: audited exam closure, bounded batch grading, gated result publication and student-owned published-result reads (PR #20).
- [x] Phase 6 merged: atomic CSV question-bank import with validation, duplicate detection, provenance, immutable versions and draft-only imports (PR #21). Current batch limit is 500 rows; native XLSX/PDF import remains open.
- [x] Phase 7 merged: permission-gated, audited student academic lifecycle commands (PR #22). Transfer remains limited to the same programme/curriculum; graduation checks remain intentionally limited as described in PR #22.
- [x] Main migration history currently contains `001` through `029`; PR #38 adds `030-default-exam-staff-roles.sql` pending CI; this tracker and README must use the repository tree as the source of truth for migration order.
- [ ] Regular staff account creation is proposed in PR #38 and awaits validation; account suspension/deactivation, session revocation on deactivation, credential reissue/recovery-code rotation and a full staff lifecycle UI remain open. Initial security administrator bootstrap is merged as an operator-only workflow.
- [ ] Full protected-table PostgreSQL RLS, real KMS verification, unauthenticated login/MFA throttling, API deployment, private storage/retention, backups/monitoring, independent security review and 20,000-concurrent-user load tests remain release blockers.
- [ ] GitHub Pages is a static preview only. A successful Pages build is not a live API/database deployment and must not be described as production readiness.


## Security hardening — 2026-12-06

- [x] Failed staff TOTP codes, replayed TOTP steps, and invalid/already-consumed recovery codes now increment the same persistent account failure counter used for incorrect passwords. The existing database lockout policy (five failures, 15-minute lock) therefore covers both authentication factors.
- [ ] Add authenticated MFA enrollment/rotation endpoints with one-time challenges, KMS-backed pending-secret encryption, and recovery-code reveal-once semantics.
- [ ] Add shared pre-authentication network throttling and production proxy/IP trust configuration; do not treat the account lockout as a substitute for IP/network abuse controls.
