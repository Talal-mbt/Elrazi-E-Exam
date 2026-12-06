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

test("staff account invitation requires global staff.manage and returns a one-time temporary credential", async () => {
  let received;
  let hashed;
  const service = createStaffDirectoryService({
    passwordHasher: { async hash(value) { hashed = value; return "$argon2id$test-hash"; } },
    random: () => Buffer.alloc(32, 7),
    staffRepository: {
      async listScopedStaff() { return { items: [], hasMore: false }; },
      async createStaffIdentityInvite(input) { received = input; return { staffId: input.targetStaffId, accountId: "account-1", loginIdentifier: input.loginIdentifier, status: "ACTIVE" }; }
    }
  });
  const manager = { type: "STAFF", staffId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", assignments: [
    { isActive: true, collegeId: null, departmentId: null, permissions: ["staff.manage"] }
  ] };
  const result = await service.inviteAccount({
    principal: manager,
    targetStaffId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    loginIdentifier: "  reviewer@elrazi.edu.sd  ",
    requestId: "request-1"
  });
  assert.equal(received.loginIdentifier, "reviewer@elrazi.edu.sd");
  assert.equal(received.passwordHash, "$argon2id$test-hash");
  assert.equal(hashed, result.temporaryPassword);
  assert.equal(result.passwordChangeRequired, true);
  assert.equal(result.mfaEnrollmentRequired, true);
  assert.equal(result.accountId, "account-1");
  assert.equal(typeof result.temporaryPassword, "string");
});

test("staff account invitation rejects scoped-only managers, self-invites and unsafe identifiers", async () => {
  let called = false;
  const service = createStaffDirectoryService({
    passwordHasher: { async hash() { return "$argon2id$hash"; } },
    staffRepository: { async listScopedStaff() { return { items: [], hasMore: false }; },
      async createStaffIdentityInvite() { called = true; } }
  });
  const scoped = { type: "STAFF", staffId: "manager", assignments: [
    { isActive: true, collegeId: "college-1", departmentId: null, permissions: ["staff.manage"] }
  ] };
  await assert.rejects(service.inviteAccount({ principal: scoped, targetStaffId: "11111111-1111-4111-8111-111111111111", loginIdentifier: "x" }), { code: "FORBIDDEN" });
  const global = { ...scoped, assignments: [{ isActive: true, collegeId: null, departmentId: null, permissions: ["staff.manage"] }] };
  await assert.rejects(service.inviteAccount({ principal: global, targetStaffId: "manager", loginIdentifier: "x" }), { code: "SELF_STAFF_ACCOUNT_INVITE_NOT_ALLOWED" });
  await assert.rejects(service.inviteAccount({ principal: global, targetStaffId: "11111111-1111-4111-8111-111111111111", loginIdentifier: "bad\nlogin" }), { code: "INVALID_STAFF_LOGIN_IDENTIFIER" });
  assert.equal(called, false);
});


test("staff account access requires global staff.manage and delegates the action", async () => {
  let received;
  const service = createStaffDirectoryService({ staffRepository: {
    async listScopedStaff() { return { items: [], hasMore: false }; },
    async updateStaffIdentityAccess(input) {
      received = input;
      return { staffId: input.targetStaffId, accountId: "account-2", status: input.action === "DISABLE" ? "DISABLED" : "ACTIVE", sessionsRevoked: input.action === "DISABLE" ? 2 : 0 };
    }
  }});
  const manager = { type: "STAFF", staffId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", assignments: [
    { isActive: true, collegeId: null, departmentId: null, permissions: ["staff.manage"] }
  ] };
  const result = await service.updateAccountAccess({
    principal: manager, targetStaffId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", action: "DISABLE", requestId: "access-1"
  });
  assert.equal(result.status, "DISABLED");
  assert.deepEqual(received, {
    actorStaffId: manager.staffId, targetStaffId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    action: "DISABLE", requestId: "access-1"
  });
});

test("staff account access rejects scoped managers, self-disable and invalid actions", async () => {
  let called = false;
  const service = createStaffDirectoryService({ staffRepository: {
    async listScopedStaff() { return { items: [], hasMore: false }; },
    async updateStaffIdentityAccess() { called = true; }
  }});
  const scoped = { type: "STAFF", staffId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", assignments: [
    { isActive: true, collegeId: "22222222-2222-4222-8222-222222222222", departmentId: null, permissions: ["staff.manage"] }
  ] };
  await assert.rejects(service.updateAccountAccess({ principal: scoped, targetStaffId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", action: "DISABLE" }), { code: "FORBIDDEN" });
  const global = { ...scoped, assignments: [{ isActive: true, collegeId: null, departmentId: null, permissions: ["staff.manage"] }] };
  await assert.rejects(service.updateAccountAccess({ principal: global, targetStaffId: global.staffId, action: "DISABLE" }), { code: "SELF_STAFF_ACCOUNT_DISABLE_NOT_ALLOWED" });
  await assert.rejects(service.updateAccountAccess({ principal: global, targetStaffId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", action: "SUSPEND" }), { code: "INVALID_STAFF_ACCOUNT_ACTION" });
  assert.equal(called, false);
});
