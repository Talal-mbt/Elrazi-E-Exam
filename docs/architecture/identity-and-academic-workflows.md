# Identity and academic workflow baseline

This document records the initial workflow contract. It is not a claim that the workflow is already live.

## 1. Student identity enrollment

1. Student starts enrollment from a phone or desktop browser.
2. Student selects passport, national ID, or birth certificate.
3. Guided camera capture requests document alignment and quality checks. If browser/device APIs cannot provide reliable guidance, the UI must offer manual capture and retry.
4. Private evidence is uploaded to a private object-storage location; it must never be served from public web assets.
5. OCR extracts only text actually present. Names in Arabic and English remain independent verbatim fields. National/document numbers are strings, preserving leading zeroes. OCR output is shown to the student for confirmation and correction; original OCR output remains distinguishable from student corrections.
6. A national ID absent from the selected document is not fabricated. The flow requests an additional accepted document or an approved manual verification route.
7. Where the identity document has a portrait, a consent-based live capture and face comparison may be attempted. A birth certificate without a portrait follows a manual university verification route.
8. Submission creates a PENDING case. It does not grant exam access.

## 2. University review

1. Authorized reviewers see only cases within their assigned scope.
2. The reviewer checks document evidence, OCR fields, live-check outcome where applicable, and the official student record.
3. The reviewer may approve, reject with a reason, or request resubmission.
4. Approval links the verified identity to the canonical student record. It must not create a second student record when an existing student is found.
5. Technical failure or low-confidence automated checks route to retry or human review; they do not silently reject a student.

## 3. Evidence deletion after approval

1. Approval queues document and temporary selfie evidence for deletion according to the approved retention policy.
2. The deletion worker removes primary objects, derived crops/thumbnails, temporary OCR artifacts and relevant caches.
3. The system verifies deletion from primary storage and records a deletion receipt without retaining the deleted image.
4. Backup copies follow a documented expiry/rotation policy; the system must not claim immediate erasure from immutable backups unless that has been technically verified.
5. Retain only the approved identity fields and minimal audit evidence required by university policy.

## 4. Academic linkage

The verified student record is linked to college, department, programme, cohort, academic year, semester and course registrations. Exam eligibility is computed server-side from active identity approval, active academic status, course registration, exam assignment, exam availability and remaining attempts.

Academic progression updates the current year/semester while preserving historical registrations and results. The university's actual college, department, programme, cohort and course structure must be supplied before production data is loaded; no institutional hierarchy is invented in this baseline.

## 5. Exam integrity

- Server time controls exam opening, deadline and automatic submission.
- The server supplies a per-attempt immutable question/option snapshot.
- Answer writes are authenticated, validated against the attempt snapshot and idempotent.
- Answer keys remain server-side and are never sent to the student client.
- Results are not visible until an authorized publication event exists.
- Browser-based controls cannot guarantee prevention of screenshots or app switching; monitoring and native-app restrictions, if later adopted, must be described accurately.

## 6. Release gates

Do not enable production student enrollment until authentication, scoped reviewer permissions, private storage, encryption/key management, audit events, evidence deletion, academic eligibility checks, backup/restore and security tests are implemented and reviewed.
Do not claim support for 20,000 concurrent candidates until representative load tests pass against the actual deployment configuration.
