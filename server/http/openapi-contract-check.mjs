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


test("staff account provisioning is documented with scope and one-time credential safeguards", () => {
  assert.ok(routes.includes('key: "admin-staff-account-create"'));
  assert.ok(routes.includes("staff/accounts"));
  assert.ok(contract.includes("  /admin/staff/accounts:"));
  assert.match(contract, /staff\.manage and staff\.roles\.manage/i);
  assert.match(contract, /same scope/i);
  assert.match(contract, /temporaryPassword/);
  assert.match(contract, /x-one-time-secret: true/);
  assert.match(contract, /must change its password and complete mandatory TOTP MFA/i);
  assert.match(contract, /does not send email/i);
});
