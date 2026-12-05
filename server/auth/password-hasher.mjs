import argon2 from "argon2";

export const ARGON2ID_OPTIONS = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  hashLength: 32
});

export const PASSWORD_POLICY = Object.freeze({
  minimumCharacters: 12,
  maximumUtf8Bytes: 1024
});

function validatePassword(password) {
  if (typeof password !== "string") {
    throw Object.assign(new TypeError("PASSWORD_INVALID"), { code: "PASSWORD_INVALID" });
  }
  const bytes = Buffer.byteLength(password, "utf8");
  if (password.length < PASSWORD_POLICY.minimumCharacters || bytes > PASSWORD_POLICY.maximumUtf8Bytes) {
    throw Object.assign(new Error("PASSWORD_POLICY_VIOLATION"), { code: "PASSWORD_POLICY_VIOLATION" });
  }
}

/**
 * Argon2id password hashing boundary.
 * Never log passwords or hashes, and never return password material to browser code.
 */
export function createPasswordHasher({ argon2Impl = argon2 } = {}) {
  if (typeof argon2Impl?.hash !== "function" || typeof argon2Impl?.verify !== "function") {
    throw new TypeError("A compatible Argon2 implementation is required.");
  }
  return Object.freeze({
    async hash(password) {
      validatePassword(password);
      return argon2Impl.hash(password, ARGON2ID_OPTIONS);
    },

    async verify(password, encodedHash) {
      if (typeof password !== "string" || typeof encodedHash !== "string" ||
          encodedHash.length > 512 || !encodedHash.startsWith("$argon2id$")) return false;
      try {
        return await argon2Impl.verify(encodedHash, password, { type: argon2.argon2id });
      } catch {
        return false;
      }
    },

    needsRehash(encodedHash) {
      if (typeof encodedHash !== "string" || !encodedHash.startsWith("$argon2id$")) return true;
      try {
        return argon2Impl.needsRehash(encodedHash, ARGON2ID_OPTIONS);
      } catch {
        return true;
      }
    }
  });
}
