# Frontend workflow and integration contract

## Current frontend surfaces

- Student Portal: overview, academic record, registered courses, examinations, published results, notifications.
- Elrazi Control Center: overview, student directory, academic structure, identity review, question bank, examinations, result approvals, staff and roles, audit log, settings.
- Examination preview: responsive question layout, option selection, review flags, navigation and countdown.
- All screens currently display clearly marked demonstration data. They do not authenticate users, read real student records, submit real exam answers or publish official results.

## API client

`src/lib/api.ts` provides typed student and administration API calls. Access tokens are held in memory only; the client does not write credentials to localStorage/sessionStorage. Production sign-in must be delegated to the university-approved OIDC provider and the API must validate its signed access tokens.

## Integration order

1. Configure OIDC login, callback, session renewal and logout. Never create a demo or shared production account.
2. Replace sample student identity and academic data with `studentApi.academicProfile()`, `studentApi.examinations()` and `studentApi.publishedResults()`.
3. Connect admin modules to scoped server endpoints; remove browser-only approval actions when server endpoints are available.
4. Complete question editor fields (4–5 options, correct key, explanation, source citation) and independent review workflow.
5. Complete exam builder (200 questions, fixed/random selection, question/option order, duration, attempts, window, cohort/course assignment).
6. Add API-backed loading, empty, validation, permission-denied and network-retry states.
7. Perform end-to-end, accessibility, security and load testing before any live university use.

## Academic data dependency

The registrar must provide the authoritative list of colleges, departments, programmes, year levels, semesters, batches/cohorts, courses and course offerings. Do not infer or seed production academic structure from the demonstration examples.
