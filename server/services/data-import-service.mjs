import { validateImportRows } from "../domain/import-validation.mjs";
import { requirePermissions } from "../domain/rbac.mjs";

const fail = (code) => Object.assign(new Error(code), { code });

/**
 * Creates encrypted, reviewable import batches. No plaintext row reaches the repository.
 * encryptionProvider must be backed by the university-approved KMS/envelope-encryption setup.
 */
export function createDataImportService({ importRepository, encryptionProvider, maxRows = 50000 }) {
  if (!importRepository || typeof importRepository.createBatch !== "function") {
    throw new TypeError("A data import repository is required.");
  }
  if (!encryptionProvider || typeof encryptionProvider.encrypt !== "function" ||
      typeof encryptionProvider.fingerprint !== "function") {
    throw new TypeError("An approved encryption and keyed-fingerprint provider is required.");
  }

  return {
    async createBatch({ principal, entityType, sourceFilename, sourceSha256, mappingVersion,
      mappingConfig = {}, rows }) {
      if (!principal?.staffId || !Array.isArray(principal.assignments)) {
        throw fail("AUTHENTICATION_REQUIRED");
      }
      const authorization = requirePermissions({
        assignments: principal.assignments,
        permissions: ["data.import.manage"]
      });
      if (!authorization.allowed) throw fail("FORBIDDEN");

      if (typeof sourceFilename !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(sourceFilename) ||
          sourceFilename.includes("..")) throw fail("INVALID_IMPORT_FILENAME");
      if (typeof sourceSha256 !== "string" || !/^[a-f0-9]{64}$/i.test(sourceSha256)) {
        throw fail("INVALID_SOURCE_CHECKSUM");
      }
      if (typeof mappingVersion !== "string" || mappingVersion.trim().length < 1 || mappingVersion.length > 64) {
        throw fail("INVALID_MAPPING_VERSION");
      }
      if (!mappingConfig || typeof mappingConfig !== "object" || Array.isArray(mappingConfig) ||
          Object.keys(mappingConfig).length > 100 ||
          Object.entries(mappingConfig).some(([field, header]) =>
            !/^[a-z][a-z0-9_]{0,63}$/.test(field) ||
            typeof header !== "string" || header.trim().length < 1 || header.length > 128 ||
            /[\r\n]/.test(header))) {
        throw fail("INVALID_MAPPING_CONFIG");
      }
      if (!Array.isArray(rows) || rows.length < 1 || rows.length > maxRows) {
        throw fail("IMPORT_ROW_LIMIT_EXCEEDED");
      }

      const validation = validateImportRows({ entityType, rows });
      const invalidByRow = new Map(validation.invalidRowDetails.map(item => [item.rowNumber, item.fieldErrors]));
      const records = [];
      for (let index = 0; index < rows.length; index++) {
        const serialized = JSON.stringify(rows[index]);
        const encrypted = await encryptionProvider.encrypt(serialized, {
          purpose: "elrazi-university-data-import",
          entityType,
          mappingVersion
        });
        if (!encrypted || !Buffer.isBuffer(encrypted.ciphertext) || encrypted.ciphertext.length < 16 ||
            !Buffer.isBuffer(encrypted.nonce) || encrypted.nonce.length !== 12 ||
            typeof encrypted.keyVersion !== "string" || !encrypted.keyVersion) {
          throw fail("IMPORT_ENCRYPTION_FAILED");
        }
        const fingerprint = await encryptionProvider.fingerprint(serialized, {
          purpose: "elrazi-university-import-row-fingerprint",
          entityType,
          mappingVersion
        });
        if (!Buffer.isBuffer(fingerprint) || fingerprint.length !== 32) {
          throw fail("IMPORT_FINGERPRINT_FAILED");
        }
        records.push({
          rowNumber: index + 1,
          payloadCiphertext: encrypted.ciphertext,
          encryptionNonce: encrypted.nonce,
          encryptionKeyVersion: encrypted.keyVersion,
          payloadFingerprint: fingerprint,
          status: invalidByRow.has(index + 1) ? "INVALID" : "VALID",
          fieldErrors: invalidByRow.get(index + 1) ?? []
        });
      }

      return importRepository.createBatch({
        entityType,
        sourceFilename,
        sourceSha256: Buffer.from(sourceSha256, "hex"),
        mappingVersion,
        createdBy: principal.staffId,
        mappingConfig,
        validation,
        records
      });
    }
  };
}
