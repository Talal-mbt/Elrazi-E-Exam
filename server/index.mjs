import { createDatabasePool } from "./db/pool.mjs";
import { createElraziSystem } from "./system.mjs";
import { KMSClient } from "@aws-sdk/client-kms";
import { createAwsKmsAdapter } from "./security/aws-kms-adapter.mjs";
import { createEnvelopeEncryptionProvider } from "./security/envelope-encryption-provider.mjs";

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

const kmsConfig = {
  region: process.env.AWS_REGION,
  dataKeyAlias: process.env.ELRAZI_KMS_DATA_KEY_ID,
  fingerprintKeyAlias: process.env.ELRAZI_KMS_FINGERPRINT_KEY_ID
};
const kmsConfigured = Object.values(kmsConfig).every((value) => typeof value === "string" && value.length > 0);
if (process.env.NODE_ENV === "production" && !kmsConfigured) {
  await databasePool.end();
  throw new Error("AWS_REGION, ELRAZI_KMS_DATA_KEY_ID and ELRAZI_KMS_FINGERPRINT_KEY_ID are required in production.");
}
if (Object.values(kmsConfig).some(Boolean) && !kmsConfigured) {
  await databasePool.end();
  throw new Error("AWS KMS configuration is incomplete; configure region and both key identifiers together.");
}
const encryptionProvider = kmsConfigured
  ? createEnvelopeEncryptionProvider({
      kms: createAwsKmsAdapter({ client: new KMSClient({ region: kmsConfig.region }) }),
      dataKeyAlias: kmsConfig.dataKeyAlias,
      fingerprintKeyAlias: kmsConfig.fingerprintKeyAlias
    })
  : null;
let server;
try {
  const system = createElraziSystem({ pool: databasePool, encryptionProvider, env: process.env });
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
