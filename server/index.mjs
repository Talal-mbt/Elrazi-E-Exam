import { createDatabasePool } from "./db/pool.mjs";
import { createElraziSystem } from "./system.mjs";
import { createOidcTokenVerifier } from "./auth/oidc-token-verifier.mjs";

const port = Number.parseInt(process.env.API_PORT ?? "8787", 10);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("API_PORT must be a valid TCP port.");
}

if (process.env.NODE_ENV === "production" && !process.env.API_ALLOWED_HOSTS) {
  throw new Error("API_ALLOWED_HOSTS is required in production; configure exact API hostnames.");
}
if (process.env.NODE_ENV === "production" && !process.env.API_ALLOWED_ORIGINS) {
  throw new Error("API_ALLOWED_ORIGINS is required in production; configure the exact HTTPS browser origins.");
}
if (process.env.NODE_ENV === "production" && !process.env.API_DATABASE_URL) {
  throw new Error("API_DATABASE_URL is required in production; do not run the API with migration credentials.");
}
const databasePool = createDatabasePool({ env: { ...process.env, DATABASE_URL: process.env.API_DATABASE_URL ?? process.env.DATABASE_URL } });
let server;
try {
  const tokenVerifier = createOidcTokenVerifier({
    issuer: process.env.OIDC_ISSUER,
    audience: process.env.OIDC_AUDIENCE,
    jwksUrl: process.env.OIDC_JWKS_URL
  });
  const system = createElraziSystem({ pool: databasePool, tokenVerifier, env: process.env });
  server = system.server;
  server.on("error", async () => {
    await databasePool.end();
    process.exitCode = 1;
  });
  server.listen(port, "0.0.0.0", () => {
    process.stdout.write(`Elrazi E-Exam API listening on port ${port} in configured mode.\\n`);
  });
} catch (error) {
  await databasePool.end();
  process.stderr.write(`Elrazi E-Exam API configuration failed: ${error?.code ?? error?.message ?? "CONFIGURATION_ERROR"}\\n`);
  process.exitCode = 1;
}

const shutdown = () => {
  if (!server?.listening) return databasePool.end().finally(() => process.exit(0));
  server.close(async () => {
    await databasePool.end();
    process.exit(0);
  });
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
