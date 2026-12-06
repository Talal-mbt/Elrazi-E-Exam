# University data import and cutover runbook

## Purpose

Prepare the platform to receive the university's real academic and student data later, without placing source spreadsheets in GitHub or mixing them with demo records. This is a workflow contract, not a claim that a production import has already been run.

## Demo database

A small fictitious academic hierarchy can be seeded only into a dedicated database whose name contains a `demo` segment. The command requires both `ELRAZI_ENV=development` and `ELRAZI_DEMO_SEED_CONFIRM=CONFIRM_DEMO_ONLY`, and refuses other database names. Run migrations first, then `npm run db:seed:demo`. It creates no real student, identity or staff records. For a clean reset, drop and recreate the dedicated demo database; never use the demo seed command against the university database.

## Import sequence

1. **Inventory and freeze the source.** Obtain an authorized export from the university's student registry. Record its owner, export date, row count, encoding and SHA-256 file checksum. Preserve the original export in the university's approved private storage, not in this repository.
2. **Agree the official mapping.** Map the university's actual names and codes to colleges, departments, programmes, cohorts, academic years, semesters, courses, course offerings, students and course registrations. Do not invent missing institutional codes or infer academic year from admission year.
3. **Normalize without losing identifiers.** Treat student numbers, national/document numbers, course codes and cohort codes as strings. Preserve leading zeroes. Keep Arabic and English names in separate fields and preserve their original spelling. Dates require an agreed format and timezone.
4. **Dry-run validation.** Map the source to canonical row shapes and run `validateImportRows`. Review row numbers, field names and error codes only; do not print personal values into logs, CI output or support tickets. Resolve duplicate identifiers with the registry before import.
5. **Encrypt staging payloads.** Before inserting any source row into `data_import_records`, encrypt the complete normalized payload using an approved envelope-encryption design. Store ciphertext, nonce and key version only. Store row integrity fingerprints as keyed HMAC values from a separate secret key, never as unsalted hashes of personal data. Keys belong in a managed secret/key service, never in source control or the database. The service now requires an injected encryption provider and fails closed if one is absent. The provider is not yet connected to a production KMS, and the import endpoints are not enabled. The import tables are not a substitute for encryption implementation.
6. **Review and approve.** An authorized registry owner confirms counts, mapping, duplicates, rejected rows and the target academic year. Import is blocked if the batch is not fully validated and approved.
7. **Commit to canonical tables.** Apply the batch using database transactions and stable external identifiers. Use upserts only where the mapping explicitly defines a safe natural key. Record source-to-target IDs and audit events. Do not overwrite verified identity data or published academic history silently.
8. **Reconcile.** Compare source totals with inserted, updated, skipped and rejected counts; verify cohort/course registration counts and representative student academic profiles. Obtain written sign-off from the university data owner.
9. **Cut over.** Keep the demo environment separate. Enable the official dataset only after backup/restore has been tested, reconciliation is signed off, authentication is configured and the production environment is approved.
10. **Retain and dispose.** Follow the university retention schedule for encrypted staging and source exports. Keep the minimal import audit trail; remove temporary files and keys according to the approved policy.

## Blank templates

- [Academic structure](import-templates/academic-structure.csv)
- [Students](import-templates/students.csv)
- [Course registrations](import-templates/course-registrations.csv)
- [Question bank](import-templates/question-bank.csv)

These files contain headers only. They are examples for preparing a mapping, not a declaration that the university uses these exact column names. The actual source export takes precedence after review with the registry owner.

## Canonical entities supported by the first validation pass

- `ACADEMIC_STRUCTURE`: `COLLEGE`, `DEPARTMENT`, `PROGRAMME`, `COHORT`, `ACADEMIC_YEAR`, `SEMESTER`, `COURSE`. Rows use `record_type`, `code`, `name_ar`, `name_en`, and `parent_code` where required.
- `STUDENT`: `student_number`, `full_name_ar`, `full_name_en`, `cohort_code`, `current_academic_year`, optional `academic_status`. Both names are required and must remain separate; encrypted staging is mandatory.
- `COURSE_REGISTRATION`: `student_number`, `course_code`, `cohort_code`, `semester_code`, optional `status`.
- `QUESTION_BANK`: `course_code`, `stem`, 4–5 uniquely keyed `options`, `correct_option_key`, `source_reference`.

The validator accepts already-mapped normalized rows. It does not parse arbitrary Excel workbooks, decide ambiguous mappings, create official records, or import identity documents. Those stages require the university's actual sample headers and approved mapping.

## Current implementation boundary

The repository now contains a row validator, permission-gated import service, transactional encrypted-record repository, schema migrations, and blank CSV headers. These are building blocks only: there is no upload endpoint, no production encryption/KMS adapter, no batch approval/commit endpoint, and no real university data loaded. `data.import.manage` and `data.import.approve` are permission vocabulary; an authorized university administrator must assign them after the actual registry workflow is agreed.

## Production blockers

- Official university export format and academic hierarchy are not yet supplied.
- OIDC provider, staff/student identity linking and MFA policy are not configured.
- Encryption/key management and private object storage are not configured.
- No database credentials or production database are attached.
- No real import has been staged, validated, committed or reconciled.

## Encryption provider contract

The import encryption service now has a KMS-neutral envelope provider contract in `server/security/envelope-encryption-provider.mjs`. It uses a fresh 256-bit data-encryption key per row, AES-256-GCM with a 96-bit nonce and authenticated context, and stores the wrapped data key inside a versioned binary envelope in the existing ciphertext column. Decryption requires the same context. Row fingerprints use a separate KMS-backed HMAC-SHA-256 key alias and are deterministic only within the same purpose/entity/mapping context.

This is an adapter boundary, not a live KMS integration. A cloud-specific adapter must implement `generateDataKey`, `decryptDataKey`, and `hmacSha256`, enforce key policies and encryption context, support key rotation/versioning, and be tested against the chosen provider. Until that adapter and its managed keys are configured, the import service must remain disabled and fail closed. Never substitute a local development key in a deployed environment.


## Independent batch review

Migration `010-import-review-approval` adds explicit `APPROVED` and `REJECTED` states. Approval requires a separate `data.import.approve` permission, a different staff member from the batch creator, a fully validated batch with zero invalid rows, and a transactional row lock plus audit event. Rejection requires a reason and is audited. This is a backend workflow foundation; it is not yet exposed as a production route or connected to an official registry approval process.



## Question-bank CSV import

The authenticated Control Center now supports a separate question-authoring CSV import for one course at a time:

- Required columns: `question_text, option_A, option_B, option_C, option_D, correct_option_key, source_reference`.
- Optional columns: `option_E, explanation`.
- UTF-8 CSV only; export Excel workbooks to CSV before upload.
- Maximum 500 questions and 4 MB per request.
- All rows are validated before insertion. The transaction is all-or-nothing: malformed rows or duplicate content reject the batch without partial writes.
- Duplicate fingerprints are checked both within the file and against the existing question bank.
- Successful imports create DRAFT questions, immutable version snapshots, a batch provenance record and an audit event. They do not auto-approve questions or make them available in examinations.
- A separate `question.import` permission is required in the assigned course scope. Imported drafts must still be submitted and independently approved under the existing question review workflow.

This feature imports question text, options, answer keys, explanations and source references only. It does not parse arbitrary .xlsx files, extract questions from PDFs, infer references, or validate the copyright/licensing status of supplied content.

## 12,000-student demo dataset

See `docs/demo-environment.md` and `docs/academic-catalog-demo.md`. The guarded seed creates exactly 12,000 synthetic students across eight configurable demo programme models, historical progression, course offerings and current registrations. Every generated academic entity is marked `is_demo=true`; programme durations without adequate current confirmation are explicitly provisional. This dataset is for workflow rehearsal only and does not represent an approved university registry export.
