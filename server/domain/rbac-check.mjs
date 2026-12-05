import test from "node:test";
import assert from "node:assert/strict";
import { hasPermission, requirePermissions } from "./rbac.mjs";

const assignments = [
  { isActive: true, collegeId: "c1", departmentId: null, permissions: ["student.read", "exam.monitor"] },
  { isActive: true, collegeId: "c1", departmentId: "d2", permissions: ["identity.case.review"] },
  { isActive: false, collegeId: null, departmentId: null, permissions: ["system.settings.manage"] }
];

test("grants active college-scoped permissions only within the assigned college", () => {
  assert.equal(hasPermission({ assignments, permission: "student.read", collegeId: "c1" }), true);
  assert.equal(hasPermission({ assignments, permission: "student.read", collegeId: "c2" }), false);
});

test("department permissions require the exact department", () => {
  assert.equal(hasPermission({ assignments, permission: "identity.case.review", collegeId: "c1", departmentId: "d2" }), true);
  assert.equal(hasPermission({ assignments, permission: "identity.case.review", collegeId: "c1", departmentId: "d3" }), false);
});

test("inactive assignments and unknown permissions are denied", () => {
  assert.equal(hasPermission({ assignments, permission: "system.settings.manage" }), false);
  assert.equal(hasPermission({ assignments, permission: "unknown.permission" }), false);
});

test("multiple permissions use all-required semantics and report missing grants", () => {
  assert.deepEqual(requirePermissions({
    assignments, permissions: ["student.read", "result.publish"], collegeId: "c1"
  }), { allowed: false, missing: ["result.publish"] });
  assert.deepEqual(requirePermissions({ assignments, permissions: [] }), {
    allowed: false, missing: ["PERMISSION_REQUIREMENT_NOT_DEFINED"]
  });
});

test("malformed assignments fail closed", () => {
  assert.equal(hasPermission({ assignments: null, permission: "student.read" }), false);
});
