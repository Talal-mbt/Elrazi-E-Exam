# Elrazi E-Exam — Security Hardening Baseline

**Status:** security requirements and implementation plan. This document is not evidence that every control below is already implemented or independently verified.

## Security objective

Protect the confidentiality, integrity and availability of Elrazi E-Exam data. The target is to make unauthorized access difficult, detectable and containable. No web or mobile application can honestly guarantee that access is impossible in every circumstance; authorized users can still capture information they are allowed to view, and compromised devices, accounts, infrastructure or supply chains remain risks.

The application is an examination platform only. Security controls cover student exam access, question-bank content, exam delivery, attempts, marking, private administrative results, reports, roles, audit and operations. Academic attributes are limited to exam eligibility and organization metadata.

## Reuse from the supplied Ultimate Medical source

The supplied source archive contains reusable security primitives and patterns, including:

- Argon2id password hashing with bounded parameters and versioned records.
- TOTP-based administrator MFA, one-time recovery codes and replay protection.
- AES-256-GCM encryption helpers, random 96-bit IVs and authenticated ciphertext.
- SHA-256 digests for opaque session identifiers and tokens.
- HttpOnly, SameSite and Secure cookie handling, short-lived MFA tickets and revocable sessions.
- Database-backed rate limiting and audit events.
- Server-side authorization and scoped role/permission checks.
- Encrypted IndexedDB pending-answer queue with a non-extractable device key, plus server acknowledgement before showing a save as confirmed.

These are starting points, not a complete security guarantee. Reuse only reviewed code and adapt it to Elrazi's independent database, identities, secrets, endpoints and threat model. Do not share Ultimate Medical accounts, tokens, encryption keys, Firebase configuration, service-role credentials or production data with Elrazi. Do not copy app-specific subscription, chat, medical Qbank or entitlement logic.

## Mandatory security architecture

### 1. Deny-by-default data access

- Enable PostgreSQL Row-Level Security on every table reachable by an application role.
- Revoke broad anonymous and authenticated table privileges; grant only the minimum required operations.
- Keep service-role/database-owner credentials server-side in the deployment secret manager. Never place them in browser bundles, APK assets, source control, logs or API responses.
- Expose data through narrow server endpoints or security-definer functions with fixed search_path, explicit authorization, strict input validation and transaction boundaries.
- Ensure direct REST/database access cannot bypass the same authorization checks.
- Add automated tests proving anonymous access is denied and cross-student/cross-role/cross-scope access is denied.

### 2. Separate identities and strong sessions

- Keep student and administrator identity domains separate; never treat an Ultimate Medical login as a university identity.
- Hash passwords using Argon2id with server-controlled, bounded parameters and unique random salts. Support safe rehash upgrades.
- Require TOTP MFA for all administrators; protect enrollment secrets with authenticated encryption and store recovery codes as one-way hashes. Consume TOTP steps and recovery codes atomically to prevent replay.
- Generate cryptographically random opaque session tokens; store only a digest server-side.
- Use host-only Secure, HttpOnly, SameSite cookies, narrow paths, short idle and absolute expiry, rotation after authentication/privilege changes, CSRF/origin checks and immediate revocation.
- Do not permit permissive cross-site cookies in production. Configure a single trusted origin; reject unexpected Origin/Host values.
- Add rate limits and progressive abuse controls for login, MFA, recovery, exam start, answer writes and imports. Avoid account-enumeration responses.

### 3. Protect question bank and answer keys

- Store correct answers, explanations, marking rules and private source material only in server-protected storage.
- Student exam payloads must contain only question text and answer options required for the active attempt. Never send correct-option IDs, explanations, grading keys, internal bank IDs, draft/review metadata or results to the student client.
- Build an immutable, server-side exam snapshot at attempt start. Randomize question and option order server-side and preserve the answer mapping only on the server.
- Prevent students from querying the question-bank tables or downloading future exam questions.
- Keep draft, submitted-for-review, approved, retired and rejected question states distinct. Require authorized review before questions can be used in a live exam.
- Audit question creation, edits, approval, import, export and exam assignment. Version questions; never silently rewrite content already used in an attempt.

### 4. Protect exam attempts and results

- Server time is authoritative for exam start, deadline, eligibility, attempt count, answer persistence, submission and grading.
- Enforce ownership and exam assignment on every attempt read/write. Use transactional, idempotent answer writes and submission.
- Encrypt pending offline answers on the device using a non-extractable key where supported, but treat device storage as untrusted. Confirm a save only after server acknowledgement.
- Lock answers at the server deadline. Reconcile queued answers only when they are valid and received before the deadline.
- Results are private to authorized administrators only, after exam closure and successful grading. Student APIs, browser bundles, notifications, exports and logs must not reveal score, grade, correct answers or analytics.
- Gate result access on both role/scope authorization and exam-closed/graded state. Record every result view and export.
- Preserve immutable exam/attempt history; changes to a question or grading policy must not alter completed attempts.

### 5. Encryption and key management

- Use TLS for all network traffic and HSTS on the production origin.
- Use AES-256-GCM or an approved authenticated-encryption construction for sensitive data at rest and temporary device queues. Use a fresh cryptographically random nonce/IV for every encryption under a key; bind records with authenticated additional data such as record type, tenant, owner and version.
- Prefer a managed KMS/envelope-encryption design for production data keys. Keep key-encryption keys outside the database and application repository. Separate keys by environment and purpose; rotate and revoke keys with a documented recovery plan.
- Do not derive long-lived database encryption keys solely from a user password or a public identifier. Do not reuse Ultimate Medical's secret or keys.
- Hash passwords with Argon2id; hash session tokens and recovery codes with SHA-256/HMAC as appropriate. Encryption is not a substitute for authorization.
- Minimize collection of identity data. Do not store identity documents or face images until a private storage, encryption, retention and deletion process is implemented and tested.

### 6. Browser, mobile and API hardening

- Apply a restrictive Content Security Policy, frame-ancestors/anti-clickjacking protection, X-Content-Type-Options: nosniff, strict Referrer-Policy and Permissions-Policy.
- Validate schemas, lengths, enums, identifiers and content types on the server; cap request sizes and upload sizes; reject unknown fields.
- Prevent SQL injection with parameterized queries; prevent XSS with context-safe rendering and sanitization of rich content; protect state-changing requests against CSRF.
- Keep authenticated responses Cache-Control: private, no-store; never cache exam payloads, answer keys, personal data or results in a public service worker/CDN.
- Use dependency lockfiles, automated dependency and secret scanning, signed/reproducible release artifacts where available, and a controlled update process.
- Android: keep secrets out of the APK, use platform secure storage for local tokens, enforce certificate validation, consider certificate pinning only with a safe rotation/fallback strategy, disable debug/WebView remote debugging in release, restrict WebView navigation/origins, and use FLAG_SECURE as a deterrent on sensitive screens. Do not claim screenshots or screen recording can be fully prevented across all devices.
- Treat root/jailbreak and device-integrity signals as risk indicators, not proof. Never trust client-side flags for eligibility, timer, score or authorization.

### 7. Audit, monitoring, backup and incident response

- Record security-relevant actions: authentication, MFA, session revocation, permission changes, student approval, question-bank changes, exam creation/start/close, answer submission, grading, result viewing/export, imports and configuration changes.
- Logs must not contain passwords, raw session tokens, MFA secrets, answer keys, full identity documents or unnecessary personal data. Protect logs against alteration and restrict access.
- Alert on repeated login/MFA failures, privilege escalation, unusual bulk exports, abnormal question access, suspicious exam activity and service errors.
- Encrypt backups, restrict backup access, define retention and test restoration. Backups must not become a bypass around production access controls.
- Maintain a documented incident process: contain, revoke sessions/keys, preserve evidence, assess exposure, notify according to university policy and recover safely.

## Result visibility rule

**Student:** can see exam availability, active exam questions, their own selected answers and submission confirmation only. No score, grade, correct-answer review, result analytics or transcript endpoint is exposed.

**Authorized administrator:** can view results only after the exam has closed and server-side grading has completed, and only within the administrator's assigned scope. Every access is audited.

## Required verification before production

1. Automated RLS and privilege tests for every protected table and storage bucket.
2. Negative authorization matrix: anonymous, student A vs student B, student vs admin, admin outside assigned faculty/department/year, revoked admin and expired sessions.
3. API response inspection confirming no answer keys, explanations, scores or results leak to student routes, notifications, caches or logs.
4. MFA replay, recovery-code reuse, session fixation, logout/revocation, CSRF, rate-limit and brute-force tests.
5. Injection, XSS, IDOR/BOLA, upload validation, cache leakage and dependency/secret scanning.
6. Penetration test by an independent qualified reviewer before real exams.
7. Physical Android/iOS/browser tests and load tests in an isolated environment.
8. Backup restore, key rotation and incident-response exercises.

## Explicit limitations

- Absolute impossibility of unauthorized access cannot be guaranteed.
- A student may photograph or otherwise capture content displayed to them; screenshot blocking is only a deterrent on supported devices.
- Encryption does not protect data after an authorized client has decrypted and displayed it.
- Security is not production-ready until controls above are implemented, deployed with correct secrets and independently tested. A design document or passing unit tests alone is insufficient.
