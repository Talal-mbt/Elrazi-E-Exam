import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const MAGIC = Buffer.from("ELZ1");
const TAG_BYTES = 16;
const fail = (code) => Object.assign(new Error(code), { code });

function contextBytes(context) {
  if (!context || typeof context !== "object" || Array.isArray(context)) throw fail("INVALID_ENCRYPTION_CONTEXT");
  const { purpose, entityType, mappingVersion } = context;
  if (![purpose, entityType, mappingVersion].every((v) => typeof v === "string" && v.length > 0 && v.length <= 128)) {
    throw fail("INVALID_ENCRYPTION_CONTEXT");
  }
  return Buffer.from(JSON.stringify({ purpose, entityType, mappingVersion }), "utf8");
}

function packEnvelope(wrappedKey, tag, ciphertext) {
  if (!Buffer.isBuffer(wrappedKey) || wrappedKey.length < 1 || wrappedKey.length > 65535 ||
      !Buffer.isBuffer(tag) || tag.length !== TAG_BYTES || !Buffer.isBuffer(ciphertext)) {
    throw fail("KMS_ENVELOPE_INVALID");
  }
  const size = Buffer.alloc(2);
  size.writeUInt16BE(wrappedKey.length);
  return Buffer.concat([MAGIC, size, wrappedKey, tag, ciphertext]);
}

function unpackEnvelope(envelope) {
  if (!Buffer.isBuffer(envelope) || envelope.length < 4 + 2 + 1 + TAG_BYTES ||
      !envelope.subarray(0, 4).equals(MAGIC)) throw fail("KMS_ENVELOPE_INVALID");
  const wrappedLength = envelope.readUInt16BE(4);
  const tagStart = 6 + wrappedLength;
  const ciphertextStart = tagStart + TAG_BYTES;
  if (!wrappedLength || ciphertextStart > envelope.length) throw fail("KMS_ENVELOPE_INVALID");
  return {
    wrappedKey: envelope.subarray(6, tagStart),
    tag: envelope.subarray(tagStart, ciphertextStart),
    ciphertext: envelope.subarray(ciphertextStart)
  };
}

/**
 * KMS-neutral AES-256-GCM envelope provider.
 * The injected KMS adapter must wrap/unwrap data keys and perform keyed HMAC-SHA-256.
 * No local master key or insecure fallback is provided.
 */
export function createEnvelopeEncryptionProvider({ kms, dataKeyAlias, fingerprintKeyAlias }) {
  if (!kms || typeof kms.generateDataKey !== "function" ||
      typeof kms.decryptDataKey !== "function" || typeof kms.hmacSha256 !== "function" ||
      typeof dataKeyAlias !== "string" || !dataKeyAlias ||
      typeof fingerprintKeyAlias !== "string" || !fingerprintKeyAlias) {
    throw new TypeError("A configured KMS adapter and separate key aliases are required.");
  }

  return {
    async encrypt(plaintext, context) {
      if (typeof plaintext !== "string") throw fail("INVALID_ENCRYPTION_PAYLOAD");
      const aad = contextBytes(context);
      const generated = await kms.generateDataKey({ keyAlias: dataKeyAlias, encryptionContext: context });
      if (!Buffer.isBuffer(generated?.plaintextKey) || generated.plaintextKey.length !== 32 ||
          !Buffer.isBuffer(generated?.encryptedDataKey) || !generated.encryptedDataKey.length ||
          typeof generated?.keyVersion !== "string" || !generated.keyVersion) {
        throw fail("KMS_DATA_KEY_GENERATION_FAILED");
      }
      const nonce = randomBytes(12);
      try {
        const cipher = createCipheriv("aes-256-gcm", generated.plaintextKey, nonce);
        cipher.setAAD(aad);
        const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
        const envelope = packEnvelope(generated.encryptedDataKey, cipher.getAuthTag(), ciphertext);
        return { ciphertext: envelope, nonce, keyVersion: generated.keyVersion };
      } finally {
        generated.plaintextKey.fill(0);
      }
    },

    async decrypt({ ciphertext, nonce, keyVersion }, context) {
      if (!Buffer.isBuffer(nonce) || nonce.length !== 12 ||
          typeof keyVersion !== "string" || !keyVersion) throw fail("KMS_ENVELOPE_INVALID");
      const aad = contextBytes(context);
      const envelope = unpackEnvelope(ciphertext);
      const dataKey = await kms.decryptDataKey({
        keyAlias: dataKeyAlias,
        encryptedDataKey: envelope.wrappedKey,
        keyVersion,
        encryptionContext: context
      });
      if (!Buffer.isBuffer(dataKey) || dataKey.length !== 32) throw fail("KMS_DATA_KEY_DECRYPTION_FAILED");
      try {
        const decipher = createDecipheriv("aes-256-gcm", dataKey, nonce);
        decipher.setAAD(aad);
        decipher.setAuthTag(envelope.tag);
        return Buffer.concat([decipher.update(envelope.ciphertext), decipher.final()]).toString("utf8");
      } catch {
        throw fail("IMPORT_DECRYPTION_FAILED");
      } finally {
        dataKey.fill(0);
      }
    },

    async fingerprint(plaintext, context) {
      if (typeof plaintext !== "string") throw fail("INVALID_FINGERPRINT_PAYLOAD");
      const digest = await kms.hmacSha256({
        keyAlias: fingerprintKeyAlias,
        data: Buffer.concat([contextBytes(context), Buffer.from([0]), Buffer.from(plaintext, "utf8")]),
        encryptionContext: context
      });
      if (!Buffer.isBuffer(digest) || digest.length !== 32) throw fail("KMS_FINGERPRINT_FAILED");
      return digest;
    }
  };
}
