import test from "node:test";
import assert from "node:assert/strict";
import { createStaffDirectoryService } from "./staff-directory-service.mjs";

const principal = {
  type: "STAFF",
  staffId: "manager-1",
  assignments: [{
    isActive: true,
    collegeId: "college-1",
    departmentId: null,
    permissions: ["staff.read"]
  }]
};

test("staff directory requires an authenticated staff principal and staff.read", async () => {
  const service = createStaffDirectoryService({ staffRepository: { async listScopedStaff() { return { items: [], hasMore: false }; } } });
  await assert.rejects(service.list({ principal: { staffId: "x", assignments: [] } }), { code: "FORBIDDEN" });
  await assert.rejects(service.list({ principal: { staffId: null, assignments: [] } }), { code: "AUTHENTICATION_REQUIRED" });
});

test("staff directory forwards only explicitly authorized scopes and bounded pagination", async () => {
  let received;
  const service = createStaffDirectoryService({ staffRepository: { async listScopedStaff(input) { received = input; return {
    items: [{ staffId: "staff-2", displayName: "Staff Two", email: "s2@example.test", isActive: true, accountStatus: "ACTIVE", mfaEnabled: true, roles: ["EXAM_COORDINATOR"], passwordHash: "must-not-leak" }],
    hasMore: true
  }; } } });
  const result = await service.list({ principal, search: "  staff ", limit: 10, offset: 20 });
  assert.deepEqual(received.scopes, [{ collegeId: "college-1", departmentId: null }]);
  assert.equal(received.search, "staff");
  assert.equal(received.limit, 10);
  assert.equal(result.items[0].staffId, "staff-2");
  assert.equal("passwordHash" in result.items[0], false);
  assert.equal(result.hasMore, true);
});

test("staff directory rejects invalid filters and never forwards unrelated role assignments", async () => {
  let called = false;
  let receivedScopes;
  const service = createStaffDirectoryService({ staffRepository: { async listScopedStaff(input) { called = true; receivedScopes = input.scopes; return { items: [], hasMore: false }; } } });
  await assert.rejects(service.list({ principal, status: "ROOT" }), { code: "INVALID_STAFF_DIRECTORY_QUERY" });
  assert.equal(called, false);
  const mixed = { ...principal, assignments: [
    ...principal.assignments,
    { isActive: true, collegeId: "college-2", departmentId: null, permissions: ["exam.read"] }
  ] };
  await service.list({ principal: mixed });
  assert.equal(called, true);
  assert.deepEqual(receivedScopes, [{ collegeId: "college-1", departmentId: null }]);
});


test("role catalog requires staff.roles.manage and never exposes roles with stronger permissions", async () => {
  let called = false;
  const service = createStaffDirectoryService({ staffRepository: { async listScopedStaff() { return { items: [], hasMore: false }; }, async listRoleCatalog() {
    called = true;
    return [
      { roleCode: "EXAM_REVIEWER", name: "Reviewer", description: null, permissions: ["exam.read"] },
      { roleCode: "SECURITY_ADMIN", name: "Security", description: null, permissions: ["security.admin"] },
      { roleCode: "EMPTY", name: "Empty", description: null, permissions: [] }
    ];
  }}});
  await assert.rejects(service.listAssignableRoles({ principal }), { code: "FORBIDDEN" });
  assert.equal(called, false);
  const manager = { ...principal, assignments: [{ ...principal.assignments[0], permissions: ["staff.roles.manage", "exam.read"] }] };
  const result = await service.listAssignableRoles({ principal: manager });
  assert.deepEqual(result.map(role => role.roleCode), ["EXAM_REVIEWER"]);
});
