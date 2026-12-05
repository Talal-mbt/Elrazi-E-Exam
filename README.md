# Elrazi E-Exam

**Independent cloud examination platform for Elrazi University.**

Elrazi E-Exam is a dedicated examination system, separate from Ultimate Medical and designed to integrate with Elrazi Digital Core later through a controlled API contract.

## Product modules

- **Student Exam Portal** — student sign-in, assigned examinations, timed MCQ sessions, answer review, submission and published results.
- **Elrazi Control Center** — scoped administrative access for student provisioning, question-bank review, exam preparation, live monitoring, result approval and publication.
- **Exam engine** — server-authoritative timers, immutable attempt snapshots, randomized question/option order, idempotent answer saves and automatic grading.
- **Operations** — audit history, notifications, exports, backups and operational monitoring.

## Reference design

The student examination screen follows the supplied Elrazi University reference: university identity and campus imagery, student identity card, countdown timer, question progress, search/navigation, large question panel with a watermark, selectable answers and previous/next controls. The submitted example student is treated as placeholder content only.

## Academic rules captured so far

- Standard examination: 200 questions.
- Default duration: 120 minutes (exam-specific duration remains configurable).
- Each correct answer: 0.5 marks; incorrect and unanswered answers: 0 marks; no negative marking.
- Question options: four or five.
- The exam author may choose a fixed set or random selection from approved questions.
- Question order and option order are independently configurable.
- Results remain unavailable to students until an authorized administrator approves and publishes them.
- Academic records are grouped by academic year (1st–5th).
- Attempts and result-release policies are configured by authorized administrators.

## Security principles

- No public student self-registration. Students are provisioned by the university.
- Student and administrator identities are separate.
- Browser clients never receive answer keys, service-role credentials or unpublished results.
- The server is authoritative for eligibility, attempt limits, deadlines, answer persistence and grading.
- Mutating actions are transactional, idempotent where applicable and audited.
- The database is deny-by-default with row-level security and server-only access to sensitive records.
- Private identity photos and documents are never placed in public assets.

## Project status

This repository is being built in staged, verifiable increments. A visual/demo interface is not a production examination service. Production activation requires the server API, database migrations, administrator authentication/MFA, deployment secrets, backup/restore verification and load testing.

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

## Separation from other projects

This repository contains no Ultimate Medical accounts, subscription data, question bank, credentials, Firebase configuration or production secrets. Elrazi Digital Core remains a separate system; future integration must use an explicitly authorized API contract.
