import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { createEnvelopeEncryptionProvider } from "./envelope-encryption-provider.mjs";

const wrapped = new Map();
const kms = {
  async generateDataKey({ keyAlias }) {
    const plaintextKey = randomBytes(32);
    const encryptedDataKey = randomBytes(48);
    wrapped.set(encryptedDataKey.toString("hex"), Buffer.from(plaintextKey));
    return { plaintextKey, encryptedDataKey, keyVersion: "test-v1" };
  },
  async decryptDataKey({ encryptedDataKey }) {
    return Buffer.from(wrapped.get(encryptedDataKey.toString("hex")) ?? []);
  },
  async hmacSha256({ data, keyAlias }) {
    return createHmac("sha256", Buffer.from("test-only-key-" + keyAlias)).update(data).digest();
  }
};
const context = { purpose: "elrazi-university-data-import", entityType: "STUDENT", mappingVersion: "v1" };

test("encrypts with an envelope and decrypts only with matching context", async () => {
  const provider = createEnvelopeEncryptionProvider({ kms, dataKeyAlias: "data-key", fingerprintKeyAlias: "fingerprint-key" });
  const encrypted = await provider.encrypt(JSON.stringify({ student_number: "000123" }), context);
  assert.equal(encrypted.nonce.length, 12);
  assert.ok(encrypted.ciphertext.length > 16);
  assert.equal(await provider.decrypt(encrypted, context), JSON.stringify({ student_number: "000123" }));
  await assert.rejects(provider.decrypt(encrypted, { ...context, entityType: "COURSE" }), { code: "IMPORT_DECRYPTION_FAILED" });
});

test("uses deterministic keyed fingerprints and rejects malformed KMS responses", async () => {
  const provider = createEnvelopeEncryptionProvider({ kms, dataKeyAlias: "data-key", fingerprintKeyAlias: "fingerprint-key" });
  const first = await provider.fingerprint("private row", context);
  const second = await provider.fingerprint("private row", context);
  assert.deepEqual(first, second);
  assert.equal(first.length, 32);
  assert.throws(() => createEnvelopeEncryptionProvider({ kms: {}, dataKeyAlias: "x", fingerprintKeyAlias: "y" }), /KMS adapter/);
});
