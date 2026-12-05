# Exam delivery, question bank and result visibility

## Product decisions

- Elrazi E-Exam is an examination-only product. Do not expand it into a general university ERP, admissions, registration, finance, HR or full student information system.
- The initial examination scope is Human Medicine: five study years, two semesters per year, with internship outside the university. Arabic and English are supported. Course/subject names and the rest of the academic catalogue will be entered later from the examination administration interface.
- The student examination experience must follow the same **Real Exam** model in the supplied Ultimate Medical source archive, specifically the dedicated Elrazi exam implementation. Reuse its behaviour and interaction pattern; adapt its code to this repository's React/Vite client and Node/PostgreSQL API rather than copying the other app's hosting, authentication or database.
- The source exam model includes an exam briefing, 200-question navigator, one-question-at-a-time MCQ interaction, previous/next navigation, answer selection, flag-for-review, answered/unanswered counts, timer, pending/saved answer feedback, final submission confirmation and a submitted confirmation screen. The source defaults are 120 minutes and 0.5 marks per correct answer with no negative marking. These remain configurable where already supported by the examination definition; do not hard-code assumptions into client-side authority.
- Server time, eligibility, deadlines, answer acceptance, attempt state and grading remain authoritative. The browser must never receive correct-answer keys or grade calculations before authorized result access.

## Question bank

- Authorized exam staff must be able to create a question from inside Elrazi Control Center.
- Manual authoring fields: course/subject assignment, question stem, four or five options, exactly one correct option, optional explanation, and source/reference attribution.
- A question is initially a draft. Submission for review and approval are separate actions; an author cannot approve their own question.
- The question bank must support search/filtering, status tracking, duplicate detection, and later bulk import. CSV is the first import format; XLSX and PDF extraction can be added as separate reviewed import workflows when specified. Imports must show a preview and validation errors before committing.
- Only approved questions can be selected into an examination. An exam's question content and option mapping are snapshotted when the attempt starts so later bank edits cannot alter a live or historical attempt.
- Do not seed real exam questions or invent the university's official question content. Administrators will add the bank later.

## Real Exam student flow

Adapt the supplied source's Real Exam experience, retaining its tested interaction concepts:
1. Exam instructions and confirmation before start.
2. Server-authorized start or resume of the student's eligible attempt.
3. Server-supplied question snapshot with randomized order/options according to exam settings.
4. One question at a time with previous/next and question navigator.
5. Answer selection, flag for review, answered/unanswered tracking.
6. Autosave with explicit server acknowledgement, retry/idempotency and safe resume.
7. Server-authoritative countdown and deadline lock.
8. Final review and explicit irreversible submission confirmation.
9. Submitted screen confirms receipt only; it must not show score, correct answers, grade, explanations or performance analytics.

## Result visibility — strict rule

- **Students never see examination results in the student application.** Do not expose student result endpoints, score/grade fields, correct answers, answer explanations, grade distributions or result analytics to student principals.
- After the examination has ended, and all non-voided attempts are finalized and graded, authorized administrators may view the result list and aggregate reports inside the protected Control Center.
- An administrator result read must verify staff identity, scoped `result.read` permission, exam ownership scope, exam closure and grading readiness on the server. UI hiding is not an access control.
- Results remain private administrative data. Do not add a student publication workflow unless the owner later changes this rule explicitly.
- Never expose results for an exam while an attempt remains in progress or awaiting grading. Return a not-ready state until the exam is closed and grading is complete.

## Not in scope

No general university ERP modules, full admissions/registration, financial management, HR, LMS, course delivery, student transcript portal or student-visible result publication. Lightweight faculty/year/semester/course/cohort metadata exists only to organize examinations and determine eligibility.
