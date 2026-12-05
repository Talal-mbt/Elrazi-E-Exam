# Frontend workflow and integration contract

## Current frontend surfaces

- Student Portal: overview, academic record, registered courses, examinations, published results, notifications.
- Elrazi Control Center: overview, student directory, academic structure, identity review, question bank, examinations, result approvals, staff and roles, audit log, settings.
- Examination preview: responsive question layout, option selection, review flags, navigation and countdown.
- All screens currently display clearly marked demonstration data. They do not authenticate users, read real student records, submit real exam answers or publish official results.

## API client

`src/lib/api.ts` provides typed student and administration API calls. Access tokens are held in memory only; the client does not write credentials to localStorage/sessionStorage. Production sign-in must be delegated to the university-approved OIDC provider and the API must validate its signed access tokens.

## Student registration UX contract

The Control Center must provide two equally supported entry paths:

- **Add one student:** a short guided form with dependent college/department/programme/cohort selectors, admission date, current level and status. Identity details are entered only through the protected identity workflow.
- **Import many students:** CSV/XLSX upload, reusable column mapping, preview, row-level validation, duplicate detection, correction/re-upload, independent approval and transactional commit. The import report must identify row numbers and safe error codes without exposing personal values.

The student directory must allow authorized edits and audited academic corrections. Promotion, repetition, freeze, reactivation, transfer, withdrawal and graduation are recorded as dated lifecycle events; automatic rules remain disabled until approved Registrar policy is configured. See [Student registration and lifecycle](student-registration-workflow.md).

## Integration order

1. Configure OIDC login, callback, session renewal and logout. Never create a demo or shared production account.
2. Replace sample student identity and academic data with `studentApi.academicProfile()`, `studentApi.examinations()` and `studentApi.publishedResults()`.
3. Implement API-backed individual student create/edit and academic lifecycle endpoints with scoped permissions and audit events.
4. Implement the encrypted bulk-import workflow against migrations 006–010; keep real imports disabled until KMS and private storage are operational.
5. Connect admin modules to scoped server endpoints; remove browser-only approval actions when server endpoints are available.
6. Complete question editor fields (4–5 options, correct key, explanation, source citation) and independent review workflow.
7. Complete exam builder (200 questions, fixed/random selection, question/option order, duration, attempts, window, cohort/course assignment).
8. Add API-backed loading, empty, validation, permission-denied and network-retry states.
9. Perform end-to-end, accessibility, security and load testing before any live university use.

## Academic data dependency

The registrar must provide the authoritative list of colleges, departments, programmes, award levels, specializations/tracks, curriculum versions, year levels, semesters, batches/cohorts, courses and course offerings. Do not infer or seed production academic structure from the demonstration examples.

## 12,000-student demonstration view

The browser preview now generates 12,000 deterministic fictional student rows across the eight demo programme models, with faculty, intake batch, year level and a small suspended subset. The student directory uses search, faculty/year/status filters and 25/50/100-row pagination to avoid rendering all rows at once. The academic-structure screen displays the researched demo catalogue and flags provisional programme durations.

This is an in-browser demonstration generator, not a live database query. The PostgreSQL seed script separately creates the same 12,000-student population, academic history and course registrations in an isolated demo database. The UI still does not call the database API until the API integration phase is completed.
