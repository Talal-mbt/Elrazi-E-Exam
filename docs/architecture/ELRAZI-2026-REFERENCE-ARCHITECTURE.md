# Elrazi E-Exam — 2026 Product & Technical Architecture

**Status:** target architecture and delivery standard; not a declaration that every capability is implemented.  
**Product boundary:** independent university examination platform. It is not an SIS, ERP, LMS, admissions, fees, HR or timetable system.

## 1. Product principles

1. Trust before convenience: the server is authoritative for identity, eligibility, exam windows, attempt limits, deadlines, answer persistence and grading.
2. One workflow, one source of truth: each business action has one owning module and one auditable state transition.
3. Least privilege by default: users see only records and actions required by their assigned university scope.
4. Student privacy: no answer keys, explanations, marks, grades or result analytics are sent to student clients.
5. Resilient delivery: autosave is visible, retryable and idempotent; submission waits for pending writes; deadlines are enforced on the server.
6. Evidence and accountability: question sources, approvals, identity decisions, exam changes and result approvals are traceable.
7. Mobile-first and accessible: journeys must work on modest Android devices, narrow screens, keyboard navigation and assistive technology.
8. No demo-to-production ambiguity: demo data and preview actions are clearly labelled and isolated from official records.

## 2. Lessons from reference platforms

| Reference | Adopt | Elrazi direction |
|---|---|---|
| Inspera Assessment | High-trust exam lifecycle, role separation, operations clarity, assessment review | Exam readiness gates, live operations, independent result review and approval |
| TAO Testing | Reusable item bank, lifecycle governance, interoperability, modularity | Versioned question bank, provenance, controlled imports and stable API boundaries |
| Moodle Quiz | Flexible question categories, random draws, timed attempts, practical authoring | Course-scoped bank, fixed/random exam assembly, independent question and option order |

These are design references, not a commitment to copy proprietary code, branding or protected assets.

## 3. Information architecture

### Student Examination Portal
- Secure sign-in and identity/session status
- Student identity and academic eligibility summary
- Assigned examinations: scheduled, open, in progress and closed
- Instructions and readiness confirmation
- Timed exam workspace: question navigator, answer state, review flags, sync state and submission
- Submission receipt only
- Help and technical incident reporting

Students must never receive results or answer explanations through this portal.

### Elrazi Control Center
1. Command dashboard — upcoming exams, active attempts, operational alerts and pending approvals.
2. Identity and eligibility — enrollment cases, document review, verified student linkage and eligibility exceptions.
3. Academic scope — colleges, departments, programmes, cohorts, years, semesters, courses and course offerings used by exams.
4. Question bank — authoring, source/provenance, tags, version history, duplicate review, moderation and approval.
5. Exam studio — blueprint, course offering, question assembly, timing, attempt rules, randomization, schedule, preview and readiness checklist.
6. Live exam operations — eligible/started/submitted/expired counts, save failures, incident log and controlled interventions.
7. Results and moderation — private grading, anomaly review, moderation, approval and authorized export.
8. People and permissions — staff accounts, role assignments, scope grants and MFA status.
9. Audit and compliance — immutable event history, data access events, exports and retention actions.
10. System operations — health, queues, backups, restore evidence, integration status and configuration.

Do not expose a module as operational until its API, permission policy, audit events, empty/error states and tests exist.

## 4. Role and approval model

Use permissions plus explicit academic scope; never rely on a hidden UI button as authorization.

| Role family | Responsibility | Separation requirement |
|---|---|---|
| Platform Security Administrator | Identity provider, security policy, emergency access | Cannot silently alter academic results |
| Examination Director | Exam policy, operational oversight, final approval | High-impact actions require reason and audit |
| Registrar / Identity Reviewer | Verify identity and academic linkage | Cannot approve own exceptional case |
| Question Author | Draft questions and citations | Cannot approve own questions |
| Question Moderator | Review quality, provenance and duplication | Approval is separate from authoring |
| Exam Coordinator | Assemble and schedule approved exams | Cannot edit approved answer keys |
| Invigilator / Proctor | Monitor assigned sessions and record incidents | No answer-key or result-edit access |
| Marker / Results Reviewer | Review private grading and flagged attempts | Dual control for moderation/final approval |
| Auditor | Read-only scoped audit and evidence access | No mutation privileges |
| Student | Own profile, eligibility and assigned attempts | No access to other students or results |

All privileged roles require MFA. Apply dual control for identity exceptions, question approval, high-impact exam changes and result moderation according to university policy.

## 5. Core domain model

Keep entities separate and link them with stable IDs:

- Identity: account, external identity subject, role assignment, scope grant, MFA credential, session and recovery code.
- Academic eligibility: student record, programme, cohort, academic year, semester, course, course registration and eligibility decision.
- Question bank: question, option, correct key, explanation, topic/tag, source citation, fingerprint, version and review decision.
- Assessment: examination, blueprint, course offering, selected question snapshot, schedule, attempt policy and publication state.
- Delivery: attempt, immutable attempt-question snapshot, answer event, save/idempotency record, deadline and submission receipt.
- Results: grading record, moderation case, approval decision and authorized export.
- Governance: audit event, incident, notification, import batch, import row result and retention/deletion record.

Official academic records must be linked from approved university sources. Demo seed records must carry explicit demo provenance and never be mistaken for official identities.

## 6. Exam lifecycle and readiness gates

Draft → Academic scope verified → Questions assembled → Moderated → Approved → Scheduled → Ready → Open → Closed → Graded → Moderated (if required) → Approved → Archived

Every transition must be a server-side command with permission/scope verification, validation, transactional state change, actor/time/reason audit evidence, idempotency where needed and safe error responses.

An exam cannot become Ready unless its course offering, eligible population, approved question set, answer keys, duration, opening/closing times, attempt policy, randomization rules, instructions and operational owner are validated.

After an exam opens, its delivered question set and option order are immutable per attempt. Corrections require an explicit incident/moderation workflow, not silent edits.

## 7. Question-bank governance

Each question requires a stable ID and version; stem and 4–5 options; one configured correct key for the current MCQ model; explanation; subject/topic tags; source/reference and content-rights status; author/reviewer and timestamps; approval state; duplicate fingerprint and review outcome.

Workflow: Draft → Submitted → Review → Approved / Rejected → Retired. Editing an approved question creates a new version and re-enters review. Attempts retain the exact approved version delivered.

Imports require dry-run preview, column mapping, row-level validation, duplicate detection, rejected-row reports, approval and transactional commit. Never partially commit an unreviewed import.

## 8. Security architecture

- University-approved OIDC or explicitly approved identity authority; no shared demo credentials or client-side authentication bypass.
- Separate student/staff authorization; scoped RBAC and deny-by-default PostgreSQL RLS.
- Argon2id for locally managed credentials; opaque high-entropy sessions stored hashed, Secure/HttpOnly/SameSite cookies, expiry, rotation and revocation.
- Mandatory administrator TOTP MFA with one-time hashed recovery codes.
- CSRF and origin validation for cookie-authenticated mutations; rate limits and abuse controls.
- Server-only secrets; envelope encryption/KMS for identity documents and sensitive fields.
- Private object storage for identity evidence; short-lived authorized access, retention schedule and verified deletion.
- Student APIs return only minimum exam data; correct keys, explanations and results remain server-side.
- Audit privileged reads and all mutations; redact secrets and sensitive identity values from logs.
- Dependency/secret scanning, migration review, threat modelling and incident-response runbooks.

RLS must be tested with separate database roles and adversarial cross-scope cases. A migration file in the repository is not proof that production RLS is enabled.

## 9. Performance, reliability and capacity

Planning envelope: 20,000 registered students. This is not a claim of verified capacity.

Before launch, test synchronized exam-start bursts, peak concurrent attempts, autosave throughput, database connection limits, mobile network loss, refresh/duplicate requests, deadline-worker recovery, queue saturation, database failover, object-storage outage and backup restoration.

Use stateless web/API instances, bounded PostgreSQL pools, indexed scope/attempt queries, background workers for deadlines and bulk operations, private object storage and centralized observability. Cache only non-sensitive read models; never cache authorization decisions or live attempt writes without correctness guarantees.

Set measurable service objectives with the university (availability, p95 response time, autosave durability, recovery point and recovery time). Load-test realistic start and autosave traffic and publish tested concurrency and bottlenecks.

## 10. Experience and design system

- One Elrazi visual system: navy institutional base, restrained crimson accent, neutral surfaces, consistent typography, spacing, radii, borders and focus states.
- Clear hierarchy: page title, context/scope, primary action, status, task content and secondary actions.
- Task-oriented dashboards and guided workflows instead of dense forms.
- Standard loading, empty, error, permission-denied, offline/retry, success and destructive-confirmation states.
- Responsive tables with filters and pagination; never render the full student population at once.
- Distraction-free exam screen with persistent timer, progress, accessible answer selection, save confirmation and submission review.
- Arabic/English-ready layouts, correct RTL, locale-aware dates/numbers and readable contrast.
- WCAG 2.2 AA target: keyboard operation, visible focus, labels, semantic headings, contrast, reduced motion and screen-reader status announcements.
- Never communicate a critical state by color alone.

## 11. Engineering boundaries

- Frontend: React views, typed API client, shared design tokens/components and experience-level route guards.
- HTTP/API: request validation, authentication context, rate limiting, origin/CSRF controls and consistent errors.
- Domain: exam lifecycle, eligibility, question validation, grading and RBAC as pure/testable logic.
- Services: orchestrate transactions and policy decisions.
- Repositories: parameterized SQL, explicit scope predicates and transaction context.
- Database: ordered migrations, constraints, indexes, RLS, audit and immutable snapshots.
- Workers: deadlines, imports, notifications, retention and deletion; idempotent and observable.
- Integrations: OIDC, KMS, private object storage and approved academic data exchange behind explicit adapters.

Avoid business rules in React components, direct SQL in route handlers, frontend-only authorization and unbounded background jobs.

## 12. Delivery sequence and exit criteria

### Phase A — Product and design foundation
Approve role matrix, academic data dictionary, exam lifecycle and screen map. Establish shared tokens/components and mobile/RTL/accessibility checks. Remove contradictory demo navigation and label every preview action.
**Exit:** signed-off workflows and consistent responsive prototype.

### Phase B — Secure identity and academic eligibility
Complete OIDC callback/session lifecycle, staff MFA, role/scope administration, identity review, verified academic import and eligibility. Complete RLS and cross-scope tests.
**Exit:** identity and eligibility are server-enforced end to end.

### Phase C — Question bank and exam studio
Complete authoring, provenance, versioning, review, import and exam readiness with audit history.
**Exit:** approved question versions assemble into immutable exam snapshots.

### Phase D — Exam delivery and operations
Complete autosave/retry/recovery, server deadlines, monitoring, incidents and submission receipts. Add live operations and invigilator-scoped actions.
**Exit:** failure-injection and realistic mobile-network tests pass.

### Phase E — Results, governance and production readiness
Complete private grading, moderation, dual approval, authorized exports, audit, monitoring, backup/restore, retention/deletion, penetration testing and load testing.
**Exit:** formal university acceptance and documented production runbooks.

## 13. Definition of done

A feature is complete only with an approved user story and role/scope definition; responsive accessible UI; server-side validation and authorization; transactional persistence and migration; audit and safe errors; unit/integration/negative security tests; API and operator documentation; passing CI build/typecheck/tests; staging acceptance and rollback/recovery plan.

## Current reality check

GitHub Pages is a static preview. It cannot prove OIDC, PostgreSQL, private storage, real student data, autosave persistence, server deadlines, security controls or 20,000-user capacity. Those require a deployed backend and dedicated staging, load and security verification.
