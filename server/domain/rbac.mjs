/**
 * Deny-by-default RBAC evaluator.
 * The caller must load active assignments and permissions from trusted storage.
 */
export function hasPermission({ assignments, permission, collegeId = null, departmentId = null }) {
  if (!Array.isArray(assignments) || typeof permission !== "string" || !permission) return false;
  return assignments.some((assignment) => {
    if (!assignment || assignment.isActive !== true) return false;
    if (!Array.isArray(assignment.permissions) || !assignment.permissions.includes(permission)) return false;

    // A global assignment (both null) applies everywhere.
    if (assignment.collegeId == null && assignment.departmentId == null) return true;

    // A department-scoped role must match the exact department and, when supplied,
    // the college context. A college-scoped role cannot cross colleges.
    if (assignment.departmentId != null) {
      return departmentId != null &&
        assignment.departmentId === departmentId &&
        (assignment.collegeId == null || assignment.collegeId === collegeId);
    }
    return collegeId != null && assignment.collegeId === collegeId;
  });
}

export function requirePermissions({ assignments, permissions, collegeId = null, departmentId = null }) {
  if (!Array.isArray(permissions) || permissions.length === 0) {
    return { allowed: false, missing: ["PERMISSION_REQUIREMENT_NOT_DEFINED"] };
  }
  const missing = permissions.filter((permission) =>
    !hasPermission({ assignments, permission, collegeId, departmentId })
  );
  return { allowed: missing.length === 0, missing };
}
