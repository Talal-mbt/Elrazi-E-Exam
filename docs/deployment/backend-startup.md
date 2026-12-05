# Backend startup and environment checklist

This repository contains a configured API composition path. It is not a deployed university service until PostgreSQL and the university identity provider are configured.

## Required server-only environment

Set these values in the hosting provider's secret/environment manager. Do not commit real values and do not place them in any `VITE_*` browser variable.

- `API_PORT`: API listener port (default `8787`).
- `DATABASE_URL`: PostgreSQL connection string for a dedicated Elrazi E-Exam database.
- `PG_POOL_MAX`: bounded connection pool size (default `20`, maximum `100`).
- `PGSSLMODE`: `require` for TLS (default); disable only for isolated local development.
- `OIDC_ISSUER`: exact HTTPS issuer value from the university-approved identity provider.
- `OIDC_AUDIENCE`: audience registered for this API.
- `OIDC_JWKS_URL`: HTTPS JSON Web Key Set endpoint from trusted provider discovery metadata.

The current token verifier deliberately accepts only RS256 signing keys. Confirm that the university provider supports RS256 access tokens before deployment. Do not weaken signature, issuer, audience, expiry, or TLS validation to make an integration work.

## First database setup

1. Provision an isolated PostgreSQL database and a least-privilege application role.
2. Store credentials in the host's secret manager.
3. Back up the empty database and confirm the target database name/environment.
4. Run `npm ci` (or `npm install` where no lockfile is maintained), then `npm run db:migrate`.
5. Verify all eleven migration IDs and checksums in `schema_migrations`.
6. Run `npm run db:seed:demo` only against a dedicated database whose name contains a `demo` segment and only with the explicit demo guard variables. Never run demo seed on university data.
7. Start the API with `npm run start:api`.

Migrations are intentionally not run automatically by API startup. Apply them as a controlled release step after backup and review.

## Health checks

- `GET /health/live`: process liveness.
- `GET /health/ready`: database connectivity check. A successful readiness response does not replace deployment, authentication, or end-to-end checks.

## Current limitations

- No production database, identity-provider tenant, JWKS endpoint, or secrets are configured in this repository.
- The university must confirm issuer, audience, signing algorithm, token type, and account-subject mapping before OIDC integration can be accepted.
- A successful CI run proves automated checks only; it does not prove live provider connectivity or 20,000-user capacity.
- Do not load real student or identity-document data until KMS-backed import encryption, private evidence storage, reviewer access controls, and retention/deletion policy are configured and tested.


## Authentication verifier security gate

The repository currently contains a narrowly scoped in-house RS256/JWKS verifier so the composition path can be exercised. It has automated negative-claim and key-validation tests, but it is not a certified OIDC implementation and has not undergone an independent security review. Before production, replace it with a maintained JOSE/OIDC library where practical, or obtain a documented independent review and provider interoperability test. Validate access-token versus ID-token semantics, issuer discovery, JWKS rotation, clock skew, and the exact university subject-to-account mapping. Never accept a token merely because its signature is valid.
