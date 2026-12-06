import { randomBytes, randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { createDatabasePool } from "../db/pool.mjs";
import { createPasswordHasher } from "../auth/password-hasher.mjs";
import { bootstrapInitialSecurityAdministrator } from "../auth/security-admin-bootstrap.mjs";

function requiredEnv(name) {
  const value = process.env[name];
  if (typeof value !== "string" || !value.trim()) throw new Error(name + "_REQUIRED");
  return value.trim();
}

async function main() {
  if (process.env.NODE_ENV !== "production") throw new Error("PRODUCTION_MODE_REQUIRED");
  if (!stdin.isTTY || !stdout.isTTY) throw new Error("BOOTSTRAP_REQUIRES_AN_INTERACTIVE_TERMINAL");

  const databaseUrl = requiredEnv("MIGRATION_DATABASE_URL");
  const ownerRole = requiredEnv("MIGRATION_SCHEMA_OWNER_ROLE");
  const readline = createInterface({ input: stdin, output: stdout });

  let pool;
  try {
    stdout.write("\nELRAZI — ONE-TIME SECURITY ADMINISTRATOR BOOTSTRAP\n");
    stdout.write("Use only after independently verifying the person's identity and authority with the university.\n\n");
    const verified = (await readline.question("Have you verified this person against official university records? Type YES: ")).trim();
    if (verified !== "YES") throw new Error("OFFICIAL_IDENTITY_VERIFICATION_NOT_CONFIRMED");

    const displayName = (await readline.question("Full official name: ")).trim();
    const email = (await readline.question("Official email (leave blank if unavailable): ")).trim() || null;
    const loginIdentifier = (await readline.question("Approved login identifier: ")).trim();
    const confirmation = (await readline.question("Type BOOTSTRAP FIRST SECURITY ADMIN to confirm: ")).trim();
    if (confirmation !== "BOOTSTRAP FIRST SECURITY ADMIN") throw new Error("BOOTSTRAP_CONFIRMATION_MISMATCH");

    const temporaryPassword = randomBytes(24).toString("base64url");
    const passwordHash = await createPasswordHasher().hash(temporaryPassword);
    pool = createDatabasePool({
      env: { ...process.env, DATABASE_URL: databaseUrl }
    });
    const result = await bootstrapInitialSecurityAdministrator({
      pool,
      ownerRole,
      displayName,
      email,
      loginIdentifier,
      passwordHash,
      requestId: randomUUID()
    });

    stdout.write("\nBOOTSTRAP COMMITTED. DISPLAY THIS TEMPORARY CREDENTIAL ONCE AND DELIVER IT THROUGH A VERIFIED SECURE CHANNEL.\n");
    stdout.write("Login identifier: " + result.loginIdentifier + "\n");
    stdout.write("Temporary password: " + temporaryPassword + "\n");
    stdout.write("Staff ID: " + result.staffId + "\n");
    stdout.write("Account ID: " + result.accountId + "\n");
    stdout.write("First login requires a password change and mandatory TOTP MFA enrollment.\n");
    stdout.write("Do not store this output in shell history, CI logs, tickets, email or source control.\n");
  } finally {
    readline.close();
    if (pool) await pool.end();
  }
}

main().catch((error) => {
  const code = typeof error?.code === "string" ? error.code : error?.message ?? "BOOTSTRAP_FAILED";
  stderrWrite(code);
  process.exitCode = 1;
});

function stderrWrite(message) {
  process.stderr.write("Security administrator bootstrap failed: " + message + "\n");
}
