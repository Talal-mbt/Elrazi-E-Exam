import test from "node:test";
import assert from "node:assert/strict";
import { createElraziSystem } from "./system.mjs";

const passwordHasher = { hash: async () => "dummy-hash", verify: async () => false };

const fakePool = { query: async () => ({ rows: [] }), connect: async () => ({ query: async () => ({ rows: [] }), release() {} }) };

test("system composition wires repositories and protected services", () => {
  const system = createElraziSystem({ pool: fakePool, passwordHasher, env: {} });
  assert.equal(typeof system.server.listen, "function");
  assert.equal(typeof system.services.authentication.login, "function");
  assert.equal(typeof system.preAuthRateLimiter.consume, "function");
  assert.equal(typeof system.services.authentication.authenticateRequest, "function");
  assert.equal(typeof system.services.authentication.changePassword, "function");
  assert.equal(typeof system.services.authentication.startMfaEnrollment, "function");
  assert.equal(typeof system.services.authentication.verifyMfaEnrollment, "function");
  assert.equal(typeof system.services.attempts.start, "function");
  assert.equal(typeof system.services.identityReview.decide, "function");
  assert.equal(typeof system.services.studentAdmin.list, "function");
  assert.equal(typeof system.services.staffDirectory.list, "function");
  assert.equal(typeof system.services.results.adminResults, "function");
  assert.equal(typeof system.services.results.publish, "function");
  assert.equal(typeof system.services.results.gradePending, "function");
  assert.equal(typeof system.services.examinations.close, "function");
});

test("system composition refuses a missing database and uses first-party local identity", () => {
  assert.throws(() => createElraziSystem({ passwordHasher }), /PostgreSQL pool/);
  const system = createElraziSystem({ pool: fakePool, passwordHasher });
  assert.equal(typeof system.services.authentication.login, "function");
});
