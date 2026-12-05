# Security baseline

- No public student self-registration: student accounts must be provisioned by the university.
- Student and administrator accounts have separate records, sessions and authorization paths.
- Never expose the Supabase service-role key in browser code or any VITE_ environment variable.
- Correct answers, explanations, attempt snapshots and unpublished grades are server-only.
- RLS is enabled and direct anon/authenticated table access is revoked by the first migration.
- The server is authoritative for student identity, enrollment, exam assignment, attempts, deadlines, answer validation and grading.
- Every administrative mutation and publication decision must be authorized by scoped permissions and written to an append-only audit record.
- Require MFA for privileged accounts, revocable sessions, strict origin checks, rate limits and secure HTTP-only cookies in the production authentication boundary.
- Identity photos/documents must be stored in private object storage and served only through short-lived authorized URLs.
- Before launch: verify backup restoration, configure monitoring, complete security review and penetration testing, and run an approved concurrency/load test.
