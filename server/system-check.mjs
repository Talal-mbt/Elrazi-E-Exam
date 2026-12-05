import test from "node:test";
import assert from "node:assert/strict";
import { createElraziSystem } from "./system.mjs";

const fakePool = { query: async () => ({ rows: [] }), connect: async () => ({ query: async () => ({ rows: [] }), release() {} }) };

test("system composition wires repositories and protected services", () => {
  const system = createElraziSystem({ pool: fakePool, tokenVerifier: { verify: async () => ({}) }, env: {} });
  assert.equal(typeof system.server.listen, "function");
  assert.equal(typeof system.services.authentication.authenticateAuthorizationHeader, "function");
  assert.equal(typeof system.services.attempts.start, "function");
  assert.equal(typeof system.services.identityReview.decide, "function");
  assert.equal(typeof system.services.results.adminResults, "function");
});

test("system composition refuses missing database or OIDC verifier", () => {
  assert.throws(() => createElraziSystem({ tokenVerifier: { verify: async () => ({}) } }), /PostgreSQL pool/);
  assert.throws(() => createElraziSystem({ pool: fakePool }), /OIDC tokenVerifier/);
});
