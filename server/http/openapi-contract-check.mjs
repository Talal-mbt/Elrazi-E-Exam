import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [routes, localAuth, contract, readme] = await Promise.all([
  readFile(new URL("./api-routes.mjs", import.meta.url), "utf8"),
  readFile(new URL("../auth/local-authentication.mjs", import.meta.url), "utf8"),
  readFile(new URL("../../docs/api/openapi.yaml", import.meta.url), "utf8"),
  readFile(new URL("../../README.md", import.meta.url), "utf8")
]);

test("the student result endpoint is documented as publication-gated", () => {
  assert.ok(routes.includes('key: "student-results"'));
  assert.ok(contract.includes("  /me/results:"));
  assert.match(contract, /authenticated student's own formally published results/i);
  assert.match(contract, /active result publication/i);
  assert.doesNotMatch(contract, /There is deliberately no student results endpoint/i);
  assert.match(readme, /only their own graded results after an authorized university staff member formally publishes them/i);
});

test("the administrative publication endpoint and permission are documented", () => {
  assert.ok(routes.includes('key: "result-publish"'));
  assert.ok(routes.includes("publish-results"));
  assert.ok(contract.includes("  /admin/examinations/{examId}/publish-results:"));
  assert.match(contract, /result\.publish permission/i);
  assert.match(contract, /publication is audited/i);
});

test("the documented production authentication matches the local cookie-session boundary", () => {
  assert.ok(routes.includes("buildSessionCookie"));
  assert.ok(localAuth.includes('["x-csrf-token"]'));
  assert.ok(contract.includes("sessionCookie:"));
  assert.ok(contract.includes("name: __Host-elrazi_session"));
  assert.ok(contract.includes("name: X-CSRF-Token"));
  assert.doesNotMatch(contract, /bearerAuth/);
});

test("staff identity invitation route and one-time credential handling are documented", () => {
  assert.ok(routes.includes('key: "admin-staff-invite"'));
  assert.ok(contract.includes("  /admin/staff/{staffId}/invite:"));
  assert.match(contract, /temporary password is returned once/i);
  assert.match(contract, /global staff\.manage permission/i);
});


test("staff account access endpoint requires MFA, revokes sessions and protects the last global security administrator", () => {
  assert.ok(routes.includes('key: "admin-staff-access"'));
  assert.ok(contract.includes("  /admin/staff/{staffId}/access:"));
  assert.match(contract, /requires a full MFA-authenticated staff principal/i);
  assert.match(contract, /every active session/i);
  assert.match(contract, /last effective global security administrator/i);
  assert.match(contract, /Re-enable is permitted only from DISABLED/i);
});


test("public login is rate-limited before password verification and fails closed without the limiter", () => {
  assert.ok(routes.includes('key: "auth-login"'));
  assert.match(routes, /consumeLoginQuota/);
  assert.match(routes, /PRE_AUTH_RATE_LIMIT_UNAVAILABLE/);
  assert.match(contract, /shared IP and KMS-fingerprinted identifier windows/i);
  assert.match(contract, /fails closed/i);
  assert.match(contract, /Pre-authentication throttling, KMS fingerprinting or PostgreSQL storage is unavailable/i);
  assert.ok(readme.includes("KMS-HMAC IP and login-identifier throttling now runs before password verification"));
});
