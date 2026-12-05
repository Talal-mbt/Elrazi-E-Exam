# Student registration and later university-data onboarding

## Product decision

The system must be usable before the Registrar supplies the final approved catalogue. Demo data remains clearly marked and isolated. Real academic records can be introduced gradually; no screen or schema assumes that the catalogue is complete on day one.

## Registration modes

### 1. Individual registration

An authorized registrar opens **Students → Add student** and enters the minimum required academic fields:

- Student number (unique; treated as text so leading zeros are preserved).
- College, department, programme and intake/cohort.
- Admission date and current academic year/level.
- Initial academic status.
- Optional identity details through the separate protected identity workflow.

The form should offer searchable dependent selectors (college → department → programme → cohort), save as a draft where permitted, and clearly distinguish an academic record from a verified identity. Names and identity numbers must use the encrypted identity-profile service; never place them in ordinary logs or import error messages.

### 2. Bulk registration

An authorized registrar uploads CSV/XLSX using a downloadable template. The workflow is:

1. Choose entity type (students or academic structure) and upload the file.
2. Map source columns to system fields; save the mapping as a reusable template.
3. Preview a small sample and show required/missing columns.
4. Validate all rows without writing official student records.
5. Report accepted, rejected and duplicate rows with row numbers, field names and safe error codes only.
6. Allow correction and re-upload, or explicitly skip invalid rows.
7. Require an independent reviewer to approve the validated batch.
8. Commit approved rows transactionally/idempotently and show a downloadable outcome report.

The encrypted staging tables introduced in migration 006 are the intended foundation. Real student files must not be staged until the production encryption/KMS adapter, private storage, permissions and audit controls are configured and tested. Never put plaintext names, national IDs, phone numbers or document images in ordinary CSV error reports.

## Student import template

Suggested columns (headers are configurable through mapping; student number is always text):

| Field | Required | Notes |
|---|---:|---|
| student_number | Yes | Unique university-issued number; preserve leading zeros |
| college_code | Yes | Must match an active catalogue entry |
| department_code | Yes | Must belong to the selected college |
| programme_code | Yes | Must belong to the selected department |
| cohort_code | Yes | Must belong to the selected programme |
| admitted_on | Recommended | ISO date YYYY-MM-DD |
| current_academic_year | Yes | Integer year/level within programme duration |
| academic_status | Yes | PENDING, ACTIVE, SUSPENDED, GRADUATED or WITHDRAWN |
| curriculum_version | Recommended | Must be valid for the cohort |
| specialization_code | Optional | Must belong to the selected programme |

Identity fields are deliberately excluded from this general spreadsheet template. They are collected and verified separately through the protected identity workflow.

## Editing and correction

- Authorized staff can edit permitted fields on an individual record.
- Bulk updates use the same preview → validation → independent approval → commit flow.
- Duplicate student numbers are blocked; the operator must choose update-existing or skip, never silently create a second student.
- Academic changes take effect on a specified date and preserve the previous cohort, level and status in the academic event history.
- Published examination attempts and results are not rewritten when a student's academic record changes.
- Destructive deletion is not the normal correction method. Use status changes and audited corrections.

## Academic lifecycle

The event model supports admission, promotion, repetition, freeze, reactivation, transfer, withdrawal, graduation and status correction. The university must supply the actual policy rules before automatic decisions are enabled. Until then, staff can record an approved event with effective date, reason code and authorizing reference; the system must not invent promotion thresholds or repeat limits.

## Catalogue can be completed later

Colleges, departments, programmes, specializations, curriculum versions, semesters and courses can be added and amended independently. Approved curriculum versions are effective-dated; cohorts remain linked to the curriculum under which they entered. Retire obsolete entries instead of deleting them when historical student or exam records refer to them.

## Permissions and audit

Suggested permission boundaries:

- `student.create`: individual student creation.
- `student.update`: permitted profile/academic corrections.
- `student.import.stage`: upload and stage bulk data.
- `student.import.validate`: validate and map rows.
- `student.import.approve`: independent approval; must not be the batch creator.
- `student.import.commit`: commit an approved batch.
- `student.lifecycle.manage`: record promotion, repetition, freeze, transfer and graduation events.

Every action must be scoped by college/department where applicable and recorded in the audit trail.

## Current implementation boundary

Migration 013 adds registration provenance and an academic lifecycle event table. The existing encrypted import staging and independent approval schema remain the basis for bulk onboarding. The user interface, API endpoints, production KMS-backed encryption and persistent database deployment still need implementation/configuration; this document is the contract, not a claim that those workflows are already live.
