import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_SECONDS = 30;
const DIGITS = 6;

export function encodeBase32(input) {
  if (!Buffer.isBuffer(input) || input.length === 0) throw new TypeError("A non-empty Buffer is required.");
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of input) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

export function decodeBase32(value) {
  if (typeof value !== "string" || !/^[A-Z2-7]+$/i.test(value)) {
    throw Object.assign(new Error("TOTP_SECRET_INVALID"), { code: "TOTP_SECRET_INVALID" });
  }
  let bits = 0;
  let buffer = 0;
  const bytes = [];
  for (const char of value.toUpperCase()) {
    buffer = (buffer << 5) | BASE32_ALPHABET.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  if (!bytes.length) throw Object.assign(new Error("TOTP_SECRET_INVALID"), { code: "TOTP_SECRET_INVALID" });
  return Buffer.from(bytes);
}

export function generateTotpSecret({ random = randomBytes } = {}) {
  return encodeBase32(random(20));
}

export function generateTotpCode(secret, { timestamp = Date.now(), stepSeconds = STEP_SECONDS } = {}) {
  if (!Number.isFinite(timestamp) || !Number.isInteger(stepSeconds) || stepSeconds < 15 || stepSeconds > 120) {
    throw new TypeError("Invalid TOTP time configuration.");
  }
  const key = Buffer.isBuffer(secret) ? secret : decodeBase32(secret);
  if (key.length < 16) throw Object.assign(new Error("TOTP_SECRET_TOO_SHORT"), { code: "TOTP_SECRET_TOO_SHORT" });
  const counter = BigInt(Math.floor(timestamp / 1000 / stepSeconds));
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(counter);
  const digest = createHmac("sha1", key).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % (10 ** DIGITS)).padStart(DIGITS, "0");
}


/** Return the matching, not-yet-accepted TOTP time step for replay-safe persistence. */
export function findTotpStep(secret, code, { timestamp = Date.now(), lastAcceptedStep = null, window = 1, stepSeconds = STEP_SECONDS } = {}) {
  if (typeof code !== "string" || !/^[0-9]{6}$/.test(code) ||
      !Number.isFinite(timestamp) || !Number.isInteger(window) || window < 0 || window > 2 ||
      !Number.isInteger(stepSeconds) || stepSeconds < 15 || stepSeconds > 120) return null;
  const currentStep = Math.floor(timestamp / 1000 / stepSeconds);
  const supplied = Buffer.from(code, "ascii");
  for (const step of [currentStep, currentStep - 1, currentStep + 1, currentStep - 2, currentStep + 2]) {
    if (Math.abs(step - currentStep) > window || step <= (lastAcceptedStep ?? -1)) continue;
    const expected = Buffer.from(generateTotpCode(secret, { timestamp: step * stepSeconds * 1000, stepSeconds }), "ascii");
    if (timingSafeEqual(supplied, expected)) return step;
  }
  return null;
}

export function verifyTotpCode(secret, code, { timestamp = Date.now(), window = 1, stepSeconds = STEP_SECONDS } = {}) {
  if (typeof code !== "string" || !/^\d{6}$/.test(code) ||
      !Number.isInteger(window) || window < 0 || window > 2) return false;
  const supplied = Buffer.from(code, "ascii");
  for (let offset = -window; offset <= window; offset += 1) {
    const expected = Buffer.from(generateTotpCode(secret, {
      timestamp: timestamp + offset * stepSeconds * 1000,
      stepSeconds
    }), "ascii");
    if (timingSafeEqual(supplied, expected)) return true;
  }
  return false;
}

export function createTotpProvisioningUri({ secret, accountLabel, issuer = "Elrazi University" }) {
  if (typeof accountLabel !== "string" || !accountLabel.trim() || accountLabel.length > 256 ||
      typeof issuer !== "string" || !issuer.trim() || issuer.length > 128) {
    throw new TypeError("A valid account label and issuer are required.");
  }
  decodeBase32(secret);
  const label = `${issuer}:${accountLabel.trim()}`;
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: String(DIGITS),
    period: String(STEP_SECONDS)
  });
  return `otpauth://totp/${encodeURIComponent(label)}?${params.toString()}`;
}

function normalizeRecoveryCode(code) {
  if (typeof code !== "string") return null;
  const normalized = code.replace(/[\s-]/g, "").toUpperCase();
  return /^[A-F0-9]{32}$/.test(normalized) ? normalized : null;
}

/** Generate high-entropy one-time recovery codes; persist only the returned SHA-256 hashes. */
export function generateRecoveryCodes({ count = 10, random = randomBytes } = {}) {
  if (!Number.isInteger(count) || count < 5 || count > 20) throw new RangeError("Recovery code count must be 5–20.");
  const recoveryCodes = [];
  const recoveryHashes = [];
  for (let i = 0; i < count; i += 1) {
    const raw = random(16).toString("hex").toUpperCase();
    recoveryCodes.push(raw.match(/.{1,4}/g).join("-"));
    recoveryHashes.push(createHash("sha256").update(raw, "ascii").digest("hex"));
  }
  return { recoveryCodes, recoveryHashes };
}

export function verifyRecoveryCode(code, storedHash) {
  const normalized = normalizeRecoveryCode(code);
  if (!normalized || typeof storedHash !== "string" || !/^[a-f0-9]{64}$/i.test(storedHash)) return false;
  const actual = createHash("sha256").update(normalized, "ascii").digest();
  const expected = Buffer.from(storedHash, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
