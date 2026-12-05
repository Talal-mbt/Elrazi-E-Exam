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

The registrar must provide the authoritative list of colleges, departments, programmes, award levels, specializations/tracks, curriculum versions, year levels, semesters, batches/cohorts, courses and course offerings. Do not infer or seed production academic structure from the demonstration examples.


## 12,000-student demonstration view

The browser preview now generates 12,000 deterministic fictional student rows across the eight demo programme models, with faculty, intake batch, year level and a small suspended subset. The student directory uses search, faculty/year/status filters and 25/50/100-row pagination to avoid rendering all rows at once. The academic-structure screen displays the researched demo catalogue and flags provisional programme durations.

This is an in-browser demonstration generator, not a live database query. The PostgreSQL seed script separately creates the same 12,000-student population, academic history and course registrations in an isolated demo database. The UI still does not call the database API until the API integration phase is completed.
