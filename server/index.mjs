import { createDatabasePool } from "./db/pool.mjs";
import { createElraziSystem } from "./system.mjs";
import { createOidcTokenVerifier } from "./auth/oidc-token-verifier.mjs";

const port = Number.parseInt(process.env.API_PORT ?? "8787", 10);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("API_PORT must be a valid TCP port.");
}

const databasePool = createDatabasePool();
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
