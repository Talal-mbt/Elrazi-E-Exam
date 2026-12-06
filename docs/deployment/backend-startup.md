# Backend startup and environment checklist

This repository contains a configured API composition path. It is not a deployed university service until production PostgreSQL, server-only secrets and the approved first-party identity-account provisioning workflow are configured.

## Required server-only environment

Set these values in the hosting provider's secret/environment manager. Do not commit real values and do not place them in any `VITE_*` browser variable.

- `API_PORT`: API listener port (default `8787`).
- `API_ALLOWED_HOSTS`: comma-separated exact `Host` header values accepted by the API. Required in production; include a port only if the public Host header includes it.
- `API_ALLOWED_ORIGINS`: comma-separated exact HTTPS browser origins allowed to perform protected write requests. Required in production. Do not include paths or wildcards.
- `API_DATABASE_URL`: PostgreSQL connection string for the non-owner, non-superuser API runtime role. Required when `NODE_ENV=production`.
- `MIGRATION_DATABASE_URL`: separate deployment-only connection string for schema migrations. Required in production only by `npm run db:migrate`; never configure it in the API service.
- `MIGRATION_SCHEMA_OWNER_ROLE`: required in production migrations; normally `elrazi_schema_owner`, a validated non-login role that the migrator may assume with `SET ROLE`.
- `DATABASE_URL`: development/CI fallback only. Production API and migration processes must not share this credential.
- `PG_POOL_MAX`: bounded connection pool size (default `20`, maximum `100`).
- `PGSSLMODE`: `require` for TLS (default); disable only for isolated local development.
The active authentication path is Elrazi's first-party local identity store with opaque HttpOnly sessions and mandatory staff TOTP. The isolated RS256/JWKS verifier is not wired into the active API composition; OIDC environment variables are not required for the current login path.

## First database setup

1. Provision an isolated PostgreSQL database, a NOLOGIN schema owner, a deployment-only migrator role, and a non-owner API runtime role with no `BYPASSRLS` or schema ownership. Follow `docs/security/postgresql-role-provisioning.md`.
2. Store the API credential only in the API service secret manager and the migration credential only in the protected deployment/operator secret manager.
3. Back up the empty database and confirm the target database name/environment.
4. Run `npm ci` (or `npm install` where no lockfile is maintained), then `npm run db:migrate`.
5. Verify all 30 migration IDs and checksums in `schema_migrations`.
6. Run `npm run db:seed:demo` only against a dedicated database whose name contains a `demo` segment and only with the explicit demo guard variables. Never run demo seed on university data.
7. On the protected production database only, run the one-time initial security administrator bootstrap from a secure interactive workstation using `docs/security/postgresql-role-provisioning.md`; do not expose this operation through HTTP.
8. Verify the administrator has changed the temporary password and completed TOTP enrollment. Migration 030 also installs the default exam staff role catalog; it does not assign roles automatically.
9. Provision subsequent staff through the scoped Staff & Roles workflow. Use only eligible roles and deliver the generated temporary credential through a separate verified secure channel.
10. Only after production API secrets, runtime grants and KMS are verified, start the API with `npm run start:api`.

Migrations are intentionally not run automatically by API startup. Apply them as a controlled release step after backup and review.

## Health checks

- `GET /health/live`: process liveness.
- `GET /health/ready`: database connectivity check. A successful readiness response does not replace deployment, authentication, or end-to-end checks.

## Request database context\n\nEvery API route is checked against the exact `API_ALLOWED_HOSTS` allowlist. Browser write requests are also checked against the exact `API_ALLOWED_ORIGINS` allowlist and cross-site Fetch Metadata is rejected. Native clients that send neither Origin nor browser Fetch Metadata remain supported. This is an additional CSRF boundary; it does not replace authentication or authorization.\n\nAuthenticated API and exam-attempt requests now execute repository work through one checked-out connection and one outer transaction. The server sets actor type, actor UUID, staff college/department scopes, and explicit global-staff scope using transaction-local settings. Repository-local transactions are nested as savepoints. Migration 015 provides safe accessor functions for later RLS policies. RLS itself is not yet enabled: it remains blocked on role/grant provisioning, complete query/worker inventory, and PostgreSQL positive/negative isolation tests.\n\n## Current limitations

- No production database, AWS KMS keys, protected object store or runtime secret set is configured in this repository.
- No real staff/student identity accounts are provisioned; the one-time initial security administrator bootstrap must be run by an authorized operator after migration.
- A successful CI run proves automated checks only; it does not prove live provider connectivity or 20,000-user capacity.
- Do not load real student or identity-document data until KMS-backed import encryption, private evidence storage, reviewer access controls, and retention/deletion policy are configured and tested.


## Authentication boundary note

The RS256/JWKS verifier remains an isolated compatibility utility and is not connected to `createElraziSystem`. The deployed login path for this release is first-party local identity with server-side opaque sessions. Do not configure or depend on OIDC until a separately reviewed provider integration is implemented and selected.
