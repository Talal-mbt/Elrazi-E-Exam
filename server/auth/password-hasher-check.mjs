import test from "node:test";
import assert from "node:assert/strict";
import { createPasswordHasher, PASSWORD_POLICY } from "./password-hasher.mjs";

const hasher = createPasswordHasher();

test("hashes passwords with Argon2id and verifies only the correct password", async () => {
  const password = "Correct-Horse-Battery-42!";
  const encoded = await hasher.hash(password);
  assert.match(encoded, /^\$argon2id\$/);
  assert.equal(await hasher.verify(password, encoded), true);
  assert.equal(await hasher.verify("Wrong-password-value", encoded), false);
  assert.equal(hasher.needsRehash(encoded), false);
});

test("rejects passwords below the minimum length and oversized UTF-8 input", async () => {
  assert.equal(PASSWORD_POLICY.minimumCharacters, 12);
  await assert.rejects(() => hasher.hash("short"), { code: "PASSWORD_POLICY_VIOLATION" });
  await assert.rejects(() => hasher.hash("x".repeat(1025)), { code: "PASSWORD_POLICY_VIOLATION" });
  await assert.rejects(() => hasher.hash(null), { code: "PASSWORD_INVALID" });
});

test("malformed or non-Argon2id hashes fail closed", async () => {
  assert.equal(await hasher.verify("some-password-value", "not-a-hash"), false);
  assert.equal(await hasher.verify("some-password-value", "$argon2id$malformed"), false);
  assert.equal(hasher.needsRehash("legacy-hash"), true);
});
