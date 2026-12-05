import { DecryptCommand, GenerateDataKeyCommand, GenerateMacCommand } from "@aws-sdk/client-kms";

/**
 * AWS KMS adapter for envelope encryption.
 * Credentials are resolved by the AWS SDK default provider chain (prefer workload IAM roles).
 * Never pass static credentials from browser code or commit them to the repository.
 */
export function createAwsKmsAdapter({ client }) {
  if (!client || typeof client.send !== "function") {
    throw new TypeError("An AWS KMS client is required.");
  }
  return Object.freeze({
    async generateDataKey({ keyAlias, encryptionContext }) {
      const result = await client.send(new GenerateDataKeyCommand({
        KeyId: keyAlias,
        KeySpec: "AES_256",
        EncryptionContext: encryptionContext
      }));
      if (!result.Plaintext || !result.CiphertextBlob || !result.KeyId) {
        throw Object.assign(new Error("KMS_DATA_KEY_GENERATION_FAILED"), { code: "KMS_DATA_KEY_GENERATION_FAILED" });
      }
      return {
        plaintextKey: Buffer.from(result.Plaintext),
        encryptedDataKey: Buffer.from(result.CiphertextBlob),
        keyVersion: result.KeyId
      };
    },

    async decryptDataKey({ encryptedDataKey, keyVersion, encryptionContext }) {
      const result = await client.send(new DecryptCommand({
        KeyId: keyVersion,
        CiphertextBlob: encryptedDataKey,
        EncryptionContext: encryptionContext
      }));
      if (!result.Plaintext) {
        throw Object.assign(new Error("KMS_DATA_KEY_DECRYPTION_FAILED"), { code: "KMS_DATA_KEY_DECRYPTION_FAILED" });
      }
      return Buffer.from(result.Plaintext);
    },

    async hmacSha256({ keyAlias, data }) {
      const result = await client.send(new GenerateMacCommand({
        KeyId: keyAlias,
        MacAlgorithm: "HMAC_SHA_256",
        Message: data
      }));
      if (!result.Mac) {
        throw Object.assign(new Error("KMS_FINGERPRINT_FAILED"), { code: "KMS_FINGERPRINT_FAILED" });
      }
      return Buffer.from(result.Mac);
    }
  });
}
