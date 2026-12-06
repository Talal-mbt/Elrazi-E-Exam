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


test("role assignment enforces the same management scope and every delegated permission", async () => {
  let received;
  const service = createStaffDirectoryService({ staffRepository: {
    async listScopedStaff() { return { items: [], hasMore: false }; },
    async getRolePermissions(roleCode) { return { roleCode, permissions: ["exam.read", "exam.monitor"] }; },
    async assignScopedRole(input) { received = input; return { assignmentId: "a-1", roleCode: input.roleCode }; }
  }});
  const manager = { type: "STAFF", staffId: "manager-1", assignments: [{
    isActive: true, collegeId: "22222222-2222-4222-8222-222222222222", departmentId: "33333333-3333-4333-8333-333333333333",
    permissions: ["staff.roles.manage", "exam.read", "exam.monitor"]
  }] };
  const result = await service.assignRole({
    principal: manager, targetStaffId: "11111111-1111-4111-8111-111111111111",
    roleCode: "EXAM_REVIEWER", collegeId: "22222222-2222-4222-8222-222222222222", departmentId: "33333333-3333-4333-8333-333333333333"
  });
  assert.equal(result.assignmentId, "a-1");
  assert.deepEqual(received.actorPermissions.sort(), ["exam.monitor", "exam.read", "staff.roles.manage"]);
  await assert.rejects(service.assignRole({
    principal: manager, targetStaffId: "22222222-2222-4222-8222-222222222222",
    roleCode: "EXAM_REVIEWER", collegeId: "44444444-4444-4444-8444-444444444444", departmentId: "55555555-5555-4555-8555-555555555555"
  }), { code: "FORBIDDEN" });
});

test("role assignment blocks self-escalation and protected administrator roles", async () => {
  let called = false;
  const service = createStaffDirectoryService({ staffRepository: {
    async listScopedStaff() { return { items: [], hasMore: false }; },
    async getRolePermissions(roleCode) {
      return { roleCode, permissions: roleCode === "SECURITY_ADMIN" ? ["security.admin"] : ["exam.read"] };
    },
    async assignScopedRole() { called = true; }
  }});
  const manager = { type: "STAFF", staffId: "manager-1", assignments: [{
    isActive: true, collegeId: null, departmentId: null,
    permissions: ["staff.roles.manage", "exam.read", "security.admin"]
  }] };
  await assert.rejects(service.assignRole({ principal: manager, targetStaffId: "manager-1", roleCode: "EXAM_REVIEWER" }), { code: "SELF_ROLE_ASSIGNMENT_NOT_ALLOWED" });
  await assert.rejects(service.assignRole({ principal: manager, targetStaffId: "11111111-1111-4111-8111-111111111111", roleCode: "SECURITY_ADMIN" }), { code: "PROTECTED_STAFF_ROLE" });
  assert.equal(called, false);
});

test("role revocation verifies assignment scope, permission ceiling and rejects own account changes", async () => {
  let revoked = false;
  const service = createStaffDirectoryService({ staffRepository: {
    async listScopedStaff() { return { items: [], hasMore: false }; },
    async getScopedRoleAssignment() { return {
      assignmentId: "44444444-4444-4444-8444-444444444444", roleCode: "EXAM_REVIEWER",
      collegeId: "22222222-2222-4222-8222-222222222222", departmentId: "33333333-3333-4333-8333-333333333333", permissions: ["exam.read"]
    }; },
    async revokeScopedRole(input) { revoked = true; return { assignmentId: input.assignmentId, revoked: true }; }
  }});
  const manager = { type: "STAFF", staffId: "manager-1", assignments: [{
    isActive: true, collegeId: "22222222-2222-4222-8222-222222222222", departmentId: "33333333-3333-4333-8333-333333333333",
    permissions: ["staff.roles.manage", "exam.read"]
  }] };
  const result = await service.revokeRole({
    principal: manager, targetStaffId: "11111111-1111-4111-8111-111111111111",
    assignmentId: "44444444-4444-4444-8444-444444444444"
  });
  assert.equal(result.revoked, true);
  assert.equal(revoked, true);
  await assert.rejects(service.revokeRole({
    principal: manager, targetStaffId: "manager-1",
    assignmentId: "44444444-4444-4444-8444-444444444444"
  }), { code: "SELF_ROLE_ASSIGNMENT_NOT_ALLOWED" });
});


test("staff account provisioning requires both protected management permissions in the same scope and returns a one-time password", async () => {
  let received;
  const secretBytes = Buffer.from("a-random-temporary-credential");
  const service = createStaffDirectoryService({
    staffRepository: {
      async listScopedStaff() { return { items: [], hasMore: false }; },
      async getRolePermissions(roleCode) { return { roleCode, permissions: ["exam.read", "exam.monitor"] }; },
      async createStaffAccount(input) {
        received = input;
        return { staffId: "11111111-1111-4111-8111-111111111111", accountId: "22222222-2222-4222-8222-222222222222",
          assignmentId: "33333333-3333-4333-8333-333333333333", roleCode: input.roleCode,
          collegeId: input.collegeId, departmentId: input.departmentId };
      }
    },
    passwordHasher: { async hash(value) { assert.equal(value, secretBytes.toString("base64url")); return "$argon2id$test-hash"; } },
    randomBytesImpl: () => secretBytes
  });
  const manager = { type: "STAFF", staffId: "99999999-9999-4999-8999-999999999999", assignments: [{
    isActive: true, collegeId: "22222222-2222-4222-8222-222222222222", departmentId: null,
    permissions: ["staff.manage", "staff.roles.manage", "exam.read", "exam.monitor"]
  }] };
  const result = await service.createAccount({
    principal: manager, displayName: "  New Staff  ", email: "new.staff@example.test",
    loginIdentifier: "NEW.STAFF", roleCode: "EXAM_REVIEWER",
    collegeId: "22222222-2222-4222-8222-222222222222", departmentId: null, requestId: "request-1"
  });
  assert.equal(result.staffId, "11111111-1111-4111-8111-111111111111");
  assert.equal(result.temporaryPassword, secretBytes.toString("base64url"));
  assert.equal(result.passwordChangeRequired, true);
  assert.equal(result.mfaEnrollmentRequired, true);
  assert.equal(received.displayName, "New Staff");
  assert.equal(received.loginIdentifier, "NEW.STAFF");
  assert.equal(received.passwordHash, "$argon2id$test-hash");
  assert.equal("temporaryPassword" in received, false);
  assert.deepEqual(received.actorPermissions.sort(), ["exam.monitor", "exam.read", "staff.manage", "staff.roles.manage"]);
});

test("staff account provisioning rejects missing scope permissions, elevated roles and permissions outside the actor ceiling", async () => {
  let createCalls = 0;
  const service = createStaffDirectoryService({
    staffRepository: {
      async listScopedStaff() { return { items: [], hasMore: false }; },
      async getRolePermissions(roleCode) {
        if (roleCode === "SECURITY_ROLE") return { roleCode, permissions: ["security.admin"] };
        return { roleCode, permissions: ["exam.read", "results.read"] };
      },
      async createStaffAccount() { createCalls++; return {}; }
    },
    passwordHasher: { async hash() { return "$argon2id$test"; } },
    randomBytesImpl: () => Buffer.from("random")
  });
  const manager = { type: "STAFF", staffId: "manager-1", assignments: [{
    isActive: true, collegeId: null, departmentId: null, permissions: ["staff.manage", "exam.read"]
  }] };
  await assert.rejects(service.createAccount({
    principal: manager, displayName: "Staff", loginIdentifier: "staff1", roleCode: "EXAM_REVIEWER"
  }), { code: "FORBIDDEN" });
  const fullManager = { ...manager, assignments: [{ ...manager.assignments[0], permissions: [...manager.assignments[0].permissions, "staff.roles.manage"] }] };
  await assert.rejects(service.createAccount({
    principal: fullManager, displayName: "Staff", loginIdentifier: "staff1", roleCode: "SECURITY_ROLE"
  }), { code: "PROTECTED_STAFF_ROLE" });
  await assert.rejects(service.createAccount({
    principal: fullManager, displayName: "Staff", loginIdentifier: "staff1", roleCode: "EXAM_REVIEWER"
  }), { code: "STAFF_ROLE_NOT_ASSIGNABLE" });
  assert.equal(createCalls, 0);
});

test("staff account provisioning rejects malformed identity fields and duplicate login identifiers without leaking credentials", async () => {
  let created = false;
  const service = createStaffDirectoryService({
    staffRepository: {
      async listScopedStaff() { return { items: [], hasMore: false }; },
      async getRolePermissions(roleCode) { return { roleCode, permissions: ["exam.read"] }; },
      async createStaffAccount() { created = true; const error = new Error("duplicate"); error.code = "23505"; error.constraint = "uq_identity_accounts_login"; throw error; }
    },
    passwordHasher: { async hash() { return "$argon2id$test"; } },
    randomBytesImpl: () => Buffer.from("random")
  });
  const manager = { type: "STAFF", staffId: "manager-1", assignments: [{
    isActive: true, collegeId: null, departmentId: null,
    permissions: ["staff.manage", "staff.roles.manage", "exam.read"]
  }] };
  await assert.rejects(service.createAccount({
    principal: manager, displayName: "Staff", email: "bad email", loginIdentifier: "staff1", roleCode: "EXAM_REVIEWER"
  }), { code: "INVALID_STAFF_ACCOUNT" });
  await assert.rejects(service.createAccount({
    principal: manager, displayName: "Staff", email: null, loginIdentifier: "staff1", roleCode: "EXAM_REVIEWER"
  }), { code: "STAFF_LOGIN_IDENTIFIER_EXISTS" });
  assert.equal(created, true);
});
