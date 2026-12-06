import test from "node:test";
import assert from "node:assert/strict";
import {
  createTotpProvisioningUri,
  decodeBase32,
  encodeBase32,
  generateRecoveryCodes,
  generateTotpCode,
  generateTotpSecret,
  findTotpStep,
  verifyRecoveryCode,
  verifyTotpCode
} from "./totp.mjs";

test("Base32 encodes and decodes RFC 4648 vectors", () => {
  const input = Buffer.from("foobar", "ascii");
  assert.equal(encodeBase32(input), "MZXW6YTBOI");
  assert.deepEqual(decodeBase32("MZXW6YTBOI"), input);
  assert.throws(() => decodeBase32("not valid!"), { code: "TOTP_SECRET_INVALID" });
});

test("TOTP matches RFC 6238 SHA-1 six-digit test vector", () => {
  const secret = Buffer.from("12345678901234567890", "ascii");
  assert.equal(generateTotpCode(secret, { timestamp: 59000 }), "287082");
  assert.equal(verifyTotpCode(secret, "287082", { timestamp: 59000, window: 0 }), true);
  assert.equal(verifyTotpCode(secret, "287083", { timestamp: 59000, window: 0 }), false);
});

test("TOTP secret and provisioning URI are valid", () => {
  const secret = generateTotpSecret();
  assert.equal(decodeBase32(secret).length, 20);
  const uri = createTotpProvisioningUri({ secret, accountLabel: "exam-admin" });
  assert.match(uri, /^otpauth:\/\/totp\//);
  assert.match(uri, /issuer=Elrazi\+University/);
});

test("TOTP accepts configured adjacent time steps only", () => {
  const secret = Buffer.from("12345678901234567890", "ascii");
  const code = generateTotpCode(secret, { timestamp: 90000 });
  assert.equal(verifyTotpCode(secret, code, { timestamp: 60000, window: 1 }), true);
  assert.equal(verifyTotpCode(secret, "123", { timestamp: 90000 }), false);
  assert.equal(verifyTotpCode(secret, "123456", { timestamp: 90000, window: 3 }), false);
});


test("TOTP step matching returns only an unaccepted step inside the allowed window", () => {
  const secret = Buffer.from("12345678901234567890", "ascii");
  const now = 90000;
  const current = Math.floor(now / 30000);
  const code = generateTotpCode(secret, { timestamp: now });
  assert.equal(findTotpStep(secret, code, { timestamp: now, lastAcceptedStep: current - 1 }), current);
  assert.equal(findTotpStep(secret, code, { timestamp: now, lastAcceptedStep: current }), null);
  assert.equal(findTotpStep(secret, "bad", { timestamp: now }), null);
});

test("recovery codes are high entropy, normalized, and stored as hashes", () => {
  const { recoveryCodes, recoveryHashes } = generateRecoveryCodes();
  assert.equal(recoveryCodes.length, 10);
  assert.equal(recoveryHashes.length, 10);
  assert.ok(recoveryCodes.every((code) => /^[A-F0-9]{4}(-[A-F0-9]{4}){7}$/.test(code)));
  assert.ok(recoveryHashes.every((hash) => /^[a-f0-9]{64}$/.test(hash)));
  assert.equal(verifyRecoveryCode(recoveryCodes[0].toLowerCase(), recoveryHashes[0]), true);
  assert.equal(verifyRecoveryCode(recoveryCodes[0], recoveryHashes[1]), false);
  assert.equal(verifyRecoveryCode("bad-code", recoveryHashes[0]), false);
  assert.throws(() => generateRecoveryCodes({ count: 2 }), RangeError);
});
