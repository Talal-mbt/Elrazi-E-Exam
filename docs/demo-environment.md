# Demo environment: 12,000 synthetic students

## Purpose and boundary

The demo database is a disposable rehearsal environment. It contains synthetic academic records only. It is not connected to the university registry, identity provider, KMS, production storage or official examination records. All inserted academic entities and students are marked `is_demo=true`; the seed is guarded by development mode, explicit confirmation and a database name containing `demo`.

Never import real student data into this dataset. Live conversion must use a separate database, approved catalogue, controlled encrypted import and independent review.

## Dataset shape

The version 1.0.0 seed creates:

- 9 demo colleges (8 undergraduate faculties plus Graduate Studies) and 9 demo departments.
- 8 draft curriculum versions and 8 generic demo specialization tracks; these are not approved academic plans.
- 8 undergraduate demo programmes, each with a draft curriculum version and a generic demo track.
- 35 intake cohorts spanning 2022–2026.
- Exactly 12,000 synthetic students: 1,500 per programme.
- 3 five-year programme models with 300 students in each of five intakes.
- 5 four-year programme models with 375 students in each of four intakes.
- 5 academic years (2022/23–2026/27), each with two semesters.
- 140 demo courses (four per programme year level), linked to their programme curriculum and generic track.
- Historical course offerings for the relevant cohort/year/semester combinations.
- Four current-semester course registrations per student (48,000 registrations).
- Academic-history snapshots for each student for every year from admission through 2026/27.
- A small, deterministic suspended-student subset to test eligibility restrictions.

The CI pipeline provisions a temporary PostgreSQL 17 service, applies all 13 migrations, runs this seed and verifies the exact row counts and programme/course links. This proves the migration and seed work together in a clean test database; it does not create a persistent hosted database for the university.

All student numbers begin with `DEMO-`. No real names, national identifiers, phone numbers, addresses, photographs or identity documents are generated.

## Registration model

Individual registration and controlled bulk registration are specified in [Student registration and lifecycle](student-registration-workflow.md). Migration 013 adds registration provenance and academic lifecycle events. Bulk import continues to rely on encrypted staging and independent approval; it must remain disabled for real student data until production KMS-backed encryption and private storage are configured and tested.

## Refresh and cleanup

The seeder is idempotent for the same seed version and uses deterministic IDs. It updates only rows marked as demo and uses demo-prefixed codes. For a full reset, destroy and recreate the isolated demo database, then run migrations and the guarded seed again. Do not use broad `TRUNCATE` commands against a shared or production database.

## Capacity interpretation

12,000 is the synthetic student-record count and initial design population. It does not mean 12,000 simultaneous exam sessions have been proven. Concurrent exam capacity, peak login traffic, autosave throughput, database connection limits, recovery behavior and network interruption handling must be tested separately with realistic load profiles.

## Running the demo

1. Provision a disposable PostgreSQL database with a name containing `demo`.
2. Set server-only `DATABASE_URL`, `ELRAZI_ENV=development` and `ELRAZI_DEMO_SEED_CONFIRM=CONFIRM_DEMO_ONLY`.
3. Run `npm run db:migrate` to apply the registered migrations.
4. Run `npm run db:seed:demo`.
5. Verify `demo_dataset_registry` reports 12,000 students and inspect rows with `is_demo=true`.
6. Never point a live student app at this demo database.
