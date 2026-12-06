# PostgreSQL production role provisioning

This is an operator runbook, not an application migration. Run it only through the university DBA control plane against the dedicated Elrazi E-Exam database. Do not paste passwords into GitHub, chat, shell history, CI logs, or repository files.

## Required roles

- `elrazi_schema_owner`: NOLOGIN, owns application schema objects; never used by API.
- `elrazi_migrator`: deployment-only LOGIN, NOINHERIT, may `SET ROLE elrazi_schema_owner`; credentials available only to the migration pipeline.
- `elrazi_api`: LOGIN, NOINHERIT, non-owner, no superuser/createdb/createrole/replication/BYPASSRLS; credentials available only to the API service.
- `elrazi_maintenance`: separate low-privilege scheduled-maintenance login; it receives execute permission only on the narrow expired-rate-bucket cleanup function.
- Optional worker roles must be created separately after their job-specific queries and RLS context have been audited.

## Provisioning template

A DBA with CREATEROLE privileges should create the roles with the hosting provider's secret-management interface or a secure interactive session. Example role attributes (set passwords out of band):

```sql
CREATE ROLE elrazi_schema_owner
  NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

CREATE ROLE elrazi_migrator
  LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

CREATE ROLE elrazi_api
  LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

CREATE ROLE elrazi_maintenance
  LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

GRANT elrazi_schema_owner TO elrazi_migrator;
```

After migration 020, grant `EXECUTE ON FUNCTION public.cleanup_expired_rate_limit_buckets()` only to `elrazi_maintenance`. Do not grant it to the API role. Schedule it through the university's approved job scheduler.\n\nDo not grant `elrazi_schema_owner`, `elrazi_migrator`, or `elrazi_maintenance` to `elrazi_api`. Do not grant API membership in any role with elevated privileges. Confirm the roles have no unintended memberships.

The deployment pipeline sets:
- `MIGRATION_DATABASE_URL` to the migrator login.
- `MIGRATION_SCHEMA_OWNER_ROLE=elrazi_schema_owner`.

The migration runner validates the role identifier and issues `SET ROLE` before schema DDL. Production migration startup fails closed if either variable is missing.

The API service sets:
- `API_DATABASE_URL` to the API login.
- It must not receive `MIGRATION_DATABASE_URL`, `MIGRATION_SCHEMA_OWNER_ROLE`, or migration credentials.

## Explicit grants

Do not use `GRANT ALL ON ALL TABLES` or default privileges as a shortcut. The API role needs a reviewed, explicit grant matrix for each repository operation. Grant only the columns required by each API path; question-answer keys and explanations must not be exposed through student-facing projections. For `api_idempotency_records`, grant only the operations used by the attempt answer service, and keep the actor-isolation RLS policy enabled. For `api_rate_limit_buckets`, grant only `SELECT`, `INSERT`, and `UPDATE` to the API role; its actor-scoped RLS policy restricts access to the current actor. Do not grant API `DELETE`. Expired bucket cleanup must run as a separate maintenance identity or scheduled DBA job.

Before release, verify:
1. `elrazi_api` is not a superuser, schema owner, member of the migrator/owner roles, or `BYPASSRLS`.
2. API role cannot create/alter/drop schema objects.
3. API role cannot read/write another actor's idempotency rows, including with missing context.
4. API role cannot directly read question answer keys or private result/identity tables unless a separately reviewed server-side path explicitly requires it.
5. Migrator can `SET ROLE elrazi_schema_owner`; API cannot.
6. Restore and backup operations use a separately controlled maintenance identity, not the API login.

## Current boundary

Only the idempotency table has an active RLS policy and an automated PostgreSQL role-isolation test. This runbook does not claim the full runtime grant matrix or full-table RLS rollout is complete. Add grants and policies incrementally with corresponding integration tests before using real university records.


## One-time initial security administrator bootstrap

Migration 029 installs the protected `ELRAZI_SECURITY_ADMIN` role and an immutable bootstrap-consumption record. It does **not** create an account, assign the role, or create a default password.

After the full migration sequence has been applied and verified, a university DBA/operator must run the bootstrap from a secure interactive workstation:

1. Independently verify the selected person's identity, employment and authority through official university records.
2. Use the deployment-only `elrazi_migrator` credential and `MIGRATION_SCHEMA_OWNER_ROLE=elrazi_schema_owner`; never use the API runtime credential.
3. Set `NODE_ENV=production`, `MIGRATION_DATABASE_URL` and `MIGRATION_SCHEMA_OWNER_ROLE` in the local secure process environment.
4. Run `npm run bootstrap:first-security-admin` in a real interactive terminal. The command requires an explicit typed confirmation and refuses non-production or non-TTY execution.
5. Deliver the generated temporary password to the verified administrator through a separate secure channel. The password is printed once only after the transaction commits; do not capture terminal output in CI logs, tickets, email or shell history.
6. The first login requires a password change and mandatory TOTP MFA enrollment. Staff login remains blocked if the production KMS envelope-encryption configuration is unavailable.

The operation uses a transaction-scoped advisory lock, checks both the immutable bootstrap state and any existing `security.admin` assignment, verifies that the protected role contains the complete permission vocabulary, and writes the staff account, identity account, global role assignment, state record and audit event atomically. Concurrent or repeated executions are rejected.

## Default exam role catalog

Migration 030 seeds nine exam-only role definitions: Question Author, Question Reviewer, Examination Coordinator, Examination Invigilator, Results Reviewer, Results Approver, Identity Reviewer, Student Directory Reader and Audit Reader. These role definitions carry only their mapped permissions and are not assigned to any staff member by migration.

After the security administrator has completed first-login password change and TOTP enrollment, staff accounts can be provisioned from the authenticated Staff & Roles interface. The caller must hold both `staff.manage` and `staff.roles.manage` at the selected college/department scope, and the selected role must be fully within the caller's permission ceiling. The UI reveals the temporary password only in the successful creation response; the administrator must deliver it separately. The recipient remains restricted until password change and mandatory MFA enrollment are complete.

The public API has no first-admin bootstrap endpoint. Do not reset `security_bootstrap_state` to recover access. Loss of all security-administrator access requires a separately approved, audited DBA break-glass recovery procedure; that is not the same operation as initial bootstrap.
