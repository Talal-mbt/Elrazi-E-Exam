# Initial security threat model

Status: design baseline; implementation and independent security review are still required.

## Assets to protect

- Student identity records, national/document numbers, identity document images and live-capture evidence.
- Student academic history, course registrations, exam eligibility and unpublished grades.
- Question bank content, answer keys, active attempts and submitted answers.
- Staff accounts, role assignments, API credentials, signing/encryption keys and audit records.

## Trust boundaries

1. Student browser/device to public API.
2. Staff browser/device to privileged administration API.
3. API service to PostgreSQL.
4. API service to private evidence/object storage and OCR/face-verification providers, if selected.
5. Deployment pipeline and secrets manager to production runtime.

## Principal threats and required controls

| Threat | Required control |
|---|---|
| Student forges identity or submits another person's document | Human review against official university source; liveness/face comparison only where appropriate; duplicate conflict queue |
| OCR invents or alters a name/number | Preserve raw OCR and reviewed values separately; student review; never auto-correct identity fields |
| Unauthorized staff views identity evidence | Scoped least-privilege roles, MFA, short-lived signed access, access audit, no public object URLs |
| Student bypasses approval or course registration | Server-side eligibility checks on every attempt start; never trust client flags |
| Student extracts answer keys | Keep keys server-side; return only option text and opaque keys before submission |
| Replay or race creates extra attempts/duplicate submissions | Database transactions, unique constraints, idempotency keys and server-side attempt counters |
| Client changes exam timer | Server-authoritative start/deadline; reject writes after deadline |
| Cross-student access through guessed IDs | Object ownership checks on every read/write; deny-by-default authorization |
| Sensitive information leaks through logs/backups | Structured redacted logs, encryption, restricted backup access and retention schedule |
| Denial of service during exam window | Rate limits, capacity planning, queue isolation, monitoring and tested recovery |
| Malicious or compromised administrator changes grades | Separate author/approver duties, immutable audit trail, re-authentication for sensitive actions |

## Identity evidence lifecycle

- Obtain explicit, informed consent before capture and explain the purpose and retention.
- Upload directly to private storage using short-lived server-issued permissions.
- Validate MIME type, actual file signature, size, dimensions and malware scanning where available.
- Never log image contents, OCR payloads, full national IDs or access tokens.
- Limit evidence access to designated reviewers; record every view/download.
- After approval, queue deletion of original images, crops, thumbnails and temporary OCR/face artifacts according to the approved policy.
- Verify deletion from primary storage and caches; backups expire under a documented rotation policy.
- Retain only the minimum approved identity fields and a non-image verification audit receipt.

## Release blockers

- Authentication provider, password/credential lifecycle, MFA and session revocation are not selected or deployed.
- PostgreSQL row-level security and authorization policies are not implemented.
- Encryption key management and private evidence storage are not configured.
- OCR and liveness/face-verification providers and their data-processing terms are not selected.
- Deletion worker, backup expiry and restoration tests are not implemented.
- No independent penetration test or representative 20,000-concurrent-user load test has passed.

No production identity evidence should be collected until these blockers are addressed and the university approves the privacy and retention policy.
