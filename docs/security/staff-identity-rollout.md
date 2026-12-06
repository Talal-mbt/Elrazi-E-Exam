# Staff identity and MFA rollout — implementation contract

**Status:** design gate for the next implementation phase. This document does not claim that staff provisioning or MFA enrollment is implemented.

## Current verified foundation

- `identity_accounts` links a local account to exactly one student or staff record.
- Staff sessions require a successful TOTP or one-time recovery-code check; staff without an enrolled MFA envelope are denied.
- TOTP secrets are stored as an encrypted envelope (ciphertext, 12-byte nonce, KMS key version); recovery codes are stored as SHA-256 hashes and consumed once.
- `identity_mfa_challenges` already supports hashed one-time challenge identifiers, short expiry, failed-attempt counters, and encrypted pending enrollment secrets.
- Role assignments are loaded from active `staff_role_assignments` and their permissions from the database.
- Current API rate limiting applies after authentication and is actor-scoped. It does not protect unauthenticated login attempts by network source.
- There is no verified staff-provisioning endpoint, first-administrator bootstrap workflow, or complete MFA enrollment/rotation API/UI yet.

## Non-negotiable trust boundaries

1. Never expose a public route that can create the first super-administrator.
2. Bootstrap the first security administrator through a one-time, operator-controlled server command or deployment job. Require a high-entropy one-time secret supplied out-of-band, Argon2id hashing, explicit confirmation, and an immutable audit event. Do not place bootstrap secrets in source control, browser code, logs, or migration seed data.
3. All later staff account invitations and role changes require an authenticated staff principal with a dedicated permission and server-loaded scope. A caller may not grant permissions they do not already hold or grant platform-wide scope unless explicitly authorized by a separate platform-security permission.
4. Provisioning creates an inactive/invited identity. It must not silently activate an account or bypass first-login password change and MFA enrollment.
5. Staff access remains denied until MFA enrollment has been completed and verified. No password-only fallback.
6. MFA pending secrets must be encrypted with the configured KMS-backed envelope provider before persistence. No local/static key fallback.
7. Enrollment challenges are opaque random values; persist only their SHA-256 digest. Enforce expiry, one-time consumption, attempt limits, account binding and atomic state transitions.
8. Show recovery codes only once after successful enrollment/rotation. Persist only hashes. Never include raw codes or TOTP secrets in audit metadata or logs.
9. MFA rotation and recovery-code regeneration require a fresh authenticated MFA session plus current-factor proof or a separately approved recovery workflow. Revoke prior recovery codes atomically.
10. Every create, invite, activate, disable, role assignment, scope change, MFA enrollment, reset, and recovery action produces a security audit event with actor, target, outcome, request ID and safe metadata.

## Required delivery slices

### A. First administrator bootstrap
- Add an explicit one-time CLI/deployment entry point, disabled by default.
- Refuse to run if an active platform security administrator already exists.
- Validate staff record and unique normalized login identifier.
- Hash the initial password with the existing Argon2id provider.
- Create the identity account as invited / must-change-password and create the initial platform-security assignment in one transaction.
- Consume the bootstrap secret atomically and record the audit event.
- Add tests for replay, concurrent bootstrap, missing staff record, duplicate login, rollback and secret redaction.

### B. Staff account lifecycle
- Add scoped list/detail/invite/disable/reactivate operations.
- Require dedicated permissions such as `staff.read`, `staff.manage`, and narrowly scoped role-management permissions; seed and document them through migrations.
- Validate staff record, role, college and department relationships in the database transaction.
- Prevent self-escalation, privilege escalation, cross-college grants, removal of the last active security administrator, and assignment of unknown/inactive roles.
- Revoke all active sessions when an account is disabled or its security-critical roles change.
- Return only safe account metadata; never return password hashes, MFA envelopes, recovery hashes or session digests.

### C. MFA enrollment and recovery
- Start enrollment only for the authenticated staff account with a recent password re-authentication or approved invitation bootstrap context.
- Generate a fresh TOTP secret; encrypt it with KMS; store it only in the pending challenge envelope.
- Return provisioning URI/secret only to the authenticated account once, over TLS, with no-store response headers.
- Verify a current TOTP step against the pending secret; enforce replay protection and consume the challenge atomically.
- On success, move the encrypted envelope to the account, enable MFA, set the accepted step, generate recovery codes, store only hashes, and audit the transition in one transaction.
- Rotation must invalidate all previous recovery codes and pending challenges, and revoke sessions as policy requires.
- Recovery must be a separately audited, dual-controlled support operation; it must not become a hidden MFA bypass.

### D. Pre-authentication abuse controls
- Add shared network-level throttling for login and MFA endpoints, separate from account lockout and authenticated actor quotas.
- Trust forwarding headers only when the direct peer is explicitly configured as a trusted proxy. Never trust arbitrary `X-Forwarded-For`.
- Store keyed HMAC fingerprints, not raw IP addresses. The HMAC key must be secret-managed and rotatable.
- Fail closed or use a documented safe fallback when shared limiter storage is unavailable.
- Test spoofed forwarding headers, IPv4/IPv6, proxy-chain parsing, shared instances, lockout interaction and privacy-safe logs.

## Acceptance gates

- All writes are transactional and idempotent where retry is possible.
- Deny-by-default authorization is enforced in service and repository layers, not only in UI routes.
- PostgreSQL RLS and database grants are tested using the actual restricted API role, not only an owner/superuser connection.
- Every new route has positive, negative, cross-scope, CSRF/origin, rate-limit and audit tests.
- Full CI and demo database migrations pass before merge.
- Production KMS, trusted-proxy configuration, backup/restore, alerting and independent security review remain separate deployment gates.
