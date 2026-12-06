import { requirePermissions } from "../domain/rbac.mjs";

const fail = (code) => Object.assign(new Error(code), { code });

export function createStaffDirectoryService({ staffRepository }) {
  if (!staffRepository || typeof staffRepository.listScopedStaff !== "function") {
    throw new TypeError("staffRepository.listScopedStaff is required.");
  }

  return Object.freeze({
    async list({ principal, search = "", status = null, limit = 25, offset = 0 }) {
      if (!principal?.staffId || !Array.isArray(principal.assignments)) {
        throw fail("AUTHENTICATION_REQUIRED");
      }
      if (typeof search !== "string" || search.length > 120 ||
          (status !== null && !["ACTIVE", "INACTIVE", "INVITED", "DISABLED"].includes(status)) ||
          !Number.isInteger(limit) || limit < 1 || limit > 100 ||
          !Number.isInteger(offset) || offset < 0 || offset > 100000) {
        throw fail("INVALID_STAFF_DIRECTORY_QUERY");
      }

      const authorizedScopes = principal.assignments.filter((assignment) =>
        assignment?.isActive === true &&
        Array.isArray(assignment.permissions) &&
        assignment.permissions.includes("staff.read")
      );
      if (!authorizedScopes.length) throw fail("FORBIDDEN");

      const result = await staffRepository.listScopedStaff({
        staffId: principal.staffId,
        scopes: authorizedScopes.map(({ collegeId = null, departmentId = null }) => ({ collegeId, departmentId })),
        search: search.trim(),
        status,
        limit,
        offset
      });
      return {
        items: result.items.map((item) => ({
          staffId: item.staffId,
          displayName: item.displayName,
          email: item.email,
          isActive: item.isActive,
          accountStatus: item.accountStatus,
          mfaEnabled: item.mfaEnabled,
          roles: item.roles
        })),
        limit,
        offset,
        hasMore: result.hasMore
      };
    }
  });
}
