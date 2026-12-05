import test from "node:test";
import assert from "node:assert/strict";
import { createAwsKmsAdapter } from "./aws-kms-adapter.mjs";

test("maps envelope operations to AWS KMS commands and returns byte buffers", async () => {
  const calls = [];
  const client = { async send(command) {
    calls.push(command);
    if (command.constructor.name === "GenerateDataKeyCommand") {
      return { Plaintext: new Uint8Array(32).fill(7), CiphertextBlob: new Uint8Array([1,2,3]), KeyId: "arn:aws:kms:region:123:key/version" };
    }
    if (command.constructor.name === "DecryptCommand") return { Plaintext: new Uint8Array(32).fill(7) };
    if (command.constructor.name === "GenerateMacCommand") return { Mac: new Uint8Array(32).fill(9) };
    throw new Error("Unexpected KMS command");
  }};
  const kms = createAwsKmsAdapter({ client });
  const context = { purpose: "elrazi-identity-totp", entityType: "IDENTITY_ACCOUNT", mappingVersion: "account:1" };
  const generated = await kms.generateDataKey({ keyAlias: "alias/elrazi-data", encryptionContext: context });
  assert.equal(generated.plaintextKey.length, 32);
  assert.deepEqual(generated.encryptedDataKey, Buffer.from([1,2,3]));
  assert.match(generated.keyVersion, /arn:aws:kms/);
  assert.equal((await kms.decryptDataKey({ encryptedDataKey: generated.encryptedDataKey, keyVersion: generated.keyVersion, encryptionContext: context })).length, 32);
  assert.equal((await kms.hmacSha256({ keyAlias: "alias/elrazi-fingerprint", data: Buffer.from("x") })).length, 32);
  assert.equal(calls.length, 3);
});

test("rejects missing KMS client", () => {
  assert.throws(() => createAwsKmsAdapter({ client: null }), /AWS KMS client/);
});
