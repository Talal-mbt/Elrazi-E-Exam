# Isolated Demo Workspace

The demo workspace is a disposable, synthetic workflow simulator. It is intentionally separate from the production PostgreSQL repositories, identity accounts, sessions, encryption keys, and import staging.

## Safety gates

The workspace refuses to start when any of these conditions is false:

- `NODE_ENV` is not `production`.
- `ELRAZI_DEMO_MODE=true` is explicitly set.
- `ELRAZI_DEMO_SEED_CONFIRM=CONFIRM_DEMO_ONLY` is explicitly set.

Never copy real student or staff data into this environment. Use only records with synthetic `DEMO-` identifiers and fictional names. The simulator is in-memory: restarting it discards changes, and reset recreates the synthetic fixtures. It does not write to the university database.

## Available demo roles

- `DEMO_ADMIN`: demo reset, synthetic student import, identity review, question authoring/review, exam lifecycle, monitoring, results and audit.
- `DEMO_REVIEWER`: identity review, independent question approval, exam monitoring, results and audit.
- `DEMO_AUTHOR`: question drafting and submission; cannot approve their own questions.
- `DEMO_INVIGILATOR`: exam read/monitor scope only.
- `DEMO_STUDENT`: own portal view, attempt start, answer save and submission.

Callers must pass a trusted server-created demo actor object. Never accept a role or student ID supplied by a public browser request as proof of identity.

## Workflows covered

- Synthetic student roster and staged import with validation, duplicate detection, explicit commit and audit trail.
- Identity-review decisions and eligibility gating.
- Question authoring, four/five-option validation, source requirement, independent review and immutable demo answer secrecy at student delivery.
- Exam creation, approved-question checks, duration/attempt settings, question/option randomization, publish and close.
- Student attempt lifecycle, deadline metadata, answer persistence, receipt-only submission and server-side demo grading.
- Result release only after exam closure, complete grading, and explicit one-time administrator approval; audited CSV export.

The demo fixtures use a small question set to make end-to-end testing practical; they do not override the official 200-question production exam rule. Production API validation remains authoritative.

The demo simulator is intentionally an isolated in-memory service. Role objects must be created by trusted server-side code; accepting a role or student ID directly from an untrusted browser would defeat its authorization model. It is not a substitute for the production identity service.

## Run checks

```sh
npm run test:demo-workspace
```

The test is also part of CI. The module is a test/development service boundary, not a public production endpoint and not yet mounted into the live authenticated Control Center. GitHub Pages remains a static UI preview and cannot run this server-side simulator.

## Later cutover

When official data becomes available, export only from authorized university systems using the separate encrypted import and approval workflow. Do not copy the in-memory demo store into production. Create a fresh protected database, provision real accounts through the reviewed bootstrap process, configure KMS and private storage, apply migrations after backups, and run the security and load-test gates before pilot use.
