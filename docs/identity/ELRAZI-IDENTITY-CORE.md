# Elrazi Identity Core — architecture and rollout

## Institutional scope
The first-party identity service belongs to **جامعة الرازي (Elrazi University)** in **Khartoum, Sudan**. The institution metadata is seeded as:
- Arabic name: جامعة الرازي
- English name: Elrazi University
- Country: SD (Sudan)
- City: Khartoum
- Time zone: Africa/Khartoum

The academic catalogue already in this repository is a synthetic demonstration model, not a registrar-certified list of current university colleges or programmes. Do not convert demo colleges, programme durations, cohorts, student numbers, or sample users into production records without written confirmation from the Registrar.

## Account classes
- STUDENT: sign-in identifier is the official student number; account must be linked to exactly one existing registrar student record.
- STAFF: sign-in identifier is a university-issued username; account must be linked to exactly one existing staff record.
- Elevated staff roles require MFA. No public self-registration and no default administrator password.
- Account creation, identity proofing, initial activation, password reset and account recovery are controlled server-side workflows.

## Authentication lifecycle
1. Normalize the submitted identifier and apply account/IP rate limits before expensive password verification.
2. Verify password using Argon2id (unique random salt; parameters benchmarked on production hardware). Never log credentials.
3. For privileged staff, require TOTP MFA. Store TOTP secrets encrypted with a server-side envelope-encryption key; show recovery codes once and store only their hashes.
4. Issue a cryptographically random opaque session token and CSRF token. Store only SHA-256 digests in PostgreSQL.
5. Set session cookie Secure, HttpOnly, SameSite=Lax (or stricter where compatible), Path=/; never put tokens in localStorage or URLs.
6. Enforce idle and absolute expiry, session rotation after login/MFA/password changes, logout/revocation and concurrent-session policy.
7. For state-changing browser requests, validate Origin and CSRF token. Use deny-by-default RBAC and the existing transaction-scoped RLS model.
8. Audit success, denial, password reset, MFA enrollment/recovery, account linking, role assignment and session revocation without logging secrets.

## Proposed initial policies
- Students: password + rate limiting; optional second factor initially, with policy configurable by Registrar/security owner.
- Staff: password + mandatory TOTP for all staff with administrative or examination privileges.
- Super administrators: mandatory TOTP, recovery codes, short session lifetimes, and no shared accounts.
- Initial student passwords: one-time activation/reset workflow; force password change at first sign-in.
- No email/SMS dependency is assumed. Recovery must be possible through Registrar-approved in-person identity verification, because delivery channels and coverage must be confirmed by the university.

## Data and privacy boundaries
- Identity database records are separate from exam attempts and question content at the application boundary, while using the same university-owned PostgreSQL deployment initially.
- Never store national ID, passport images, plaintext OTP, passwords, recovery codes, or raw session tokens in audit metadata.
- Sensitive TOTP secrets require authenticated encryption and key rotation; key material remains in deployment secrets, never in GitHub or frontend bundles.
- All identity-account tables are server-only. Browser clients never connect directly to PostgreSQL.
- Account disablement must revoke all sessions and deny exam access immediately.

## Rollout stages
1. Schema and institution metadata (this migration).
2. Password verification (Argon2id), local login, opaque sessions, CSRF and rate limiting.
3. TOTP enrollment/verification and one-time recovery codes.
4. Admin-only account provisioning and student/staff record linking.
5. Frontend sign-in, MFA challenge, password change, logout and session-expiry UX.
6. Audit, abuse tests, RLS/grant review, recovery drills and load tests.
7. Registrar approval of actual academic structures and identity data before production activation.

## Production gates
Do not create the first super-admin credential until the owner-controlled bootstrap process, encryption key management, backup/restore, account recovery and MFA enrollment have been tested. Never seed a known password in migrations or demo data.

## Implementation status and release gate

### Implemented security primitives

- `server/auth/password-hasher.mjs` uses the maintained `argon2` package with Argon2id (19 MiB memory, 2 iterations, parallelism 1, 32-byte output) and enforces a 12-character minimum / 1,024-byte UTF-8 maximum.
- Password-hasher tests cover valid verification, wrong-password rejection, policy enforcement, and malformed-hash failure.
- `server/auth/totp.mjs` implements RFC 6238 six-digit TOTP, Base32 secret generation/decoding, provisioning URIs, constant-time code checks, and high-entropy one-time recovery-code generation with SHA-256 digests.
- TOTP tests include RFC 6238 vectors, time-window boundaries, and recovery-code hash verification.
- `server/auth/local-session.mjs` creates independent 256-bit opaque session and CSRF tokens.
- Only SHA-256 digests are intended for persistence; raw session credentials are returned for the HTTP cookie boundary only.
- Session token and CSRF digest comparisons use constant-time comparisons.
- Production session cookies use the `__Host-` prefix, `Secure`, `HttpOnly`, `Path=/`, and `SameSite=Lax`; no Domain attribute is emitted.
- The CSRF cookie is intentionally readable by same-origin browser code and must be echoed in a request header; the server also verifies its stored digest.
- Duplicate security-cookie names are rejected rather than ambiguously selecting one.
- Logout cookie-clearing helpers expire both session and CSRF cookies.
- Node test coverage is registered in `npm run test:api`.

### Not yet implemented / release blockers

These primitives are not a complete authentication service and are not wired into the API yet. The Argon2id module is implemented, but the local login flow that invokes it, account lookup/provisioning, database-backed session lifecycle, login/logout endpoints, CSRF and Origin enforcement for cookie-authenticated requests, TOTP enrollment/verification, atomic recovery-code consumption, forced password change, sign-in UI, and full integration tests remain required. The existing API still requires the injected OIDC bearer-token verifier. Do not enable production use until these blockers are completed and independently tested.
