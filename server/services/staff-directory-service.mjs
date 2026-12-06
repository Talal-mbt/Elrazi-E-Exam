const fail = (code) => Object.assign(new Error(code), { code });

export function createStaffDirectoryService({ staffRepository }) {
  if (!staffRepository || typeof staffRepository.listScopedStaff !== "function") {
    throw new TypeError("staffRepository.listScopedStaff is required.");
  }

  return Object.freeze({
    async getDetail({ principal, targetStaffId }) {
      if (!principal?.staffId || !Array.isArray(principal.assignments)) throw fail("AUTHENTICATION_REQUIRED");
      if (typeof targetStaffId !== "string" || !/^[0-9a-f-]{36}$/i.test(targetStaffId)) throw fail("INVALID_STAFF_ID");
      if (typeof staffRepository.getScopedStaffDetail !== "function") throw fail("STAFF_DETAIL_UNAVAILABLE");
      const scopes = principal.assignments.filter((a) => a?.isActive === true &&
        Array.isArray(a.permissions) && a.permissions.includes("staff.read"))
        .map(({ collegeId = null, departmentId = null }) => ({ collegeId, departmentId }));
      if (!scopes.length) throw fail("FORBIDDEN");
      const record = await staffRepository.getScopedStaffDetail({
        staffId: principal.staffId, targetStaffId, scopes
      });
      if (!record) throw fail("STAFF_RECORD_NOT_FOUND");
      return {
        staffId: record.staffId, displayName: record.displayName, email: record.email,
        isActive: record.isActive, accountStatus: record.accountStatus, mfaEnabled: record.mfaEnabled,
        assignments: record.assignments.map((a) => ({
          roleCode: a.roleCode, collegeId: a.collegeId, departmentId: a.departmentId,
          permissions: Array.isArray(a.permissions) ? a.permissions : []
        }))
      };
    },

    async list({ principal, search = "", status = null, limit = 25, offset = 0 }) {
      if (!principal?.staffId || !Array.isArray(principal.assignments)) {
        throw fail("AUTHENTICATION_REQUIRED");
      }
      if (typeof search !== "string" || search.length > 120 ||
          (status !== null && !["ACTIVE", "INVITED", "LOCKED", "DISABLED"].includes(status)) ||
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
    },

    /** Only expose roles whose every permission the actor already holds. */
    async listAssignableRoles({ principal }) {
      if (!principal?.staffId || !Array.isArray(principal.assignments)) {
        throw fail("AUTHENTICATION_REQUIRED");
      }
      const managerAssignments = principal.assignments.filter((assignment) =>
        assignment?.isActive === true &&
        Array.isArray(assignment.permissions) &&
        assignment.permissions.includes("staff.roles.manage")
      );
      if (!managerAssignments.length) throw fail("FORBIDDEN");
      if (typeof staffRepository.listRoleCatalog !== "function") throw fail("STAFF_ROLE_CATALOG_UNAVAILABLE");
      const heldPermissions = new Set(managerAssignments.flatMap((assignment) => assignment.permissions));
      const roles = await staffRepository.listRoleCatalog();
      return roles.filter((role) =>
        Array.isArray(role.permissions) && role.permissions.length > 0 && role.permissions.every((permission) => heldPermissions.has(permission))
      ).map((role) => ({
        roleCode: role.roleCode, name: role.name, description: role.description,
        permissions: role.permissions
      }));
    }
  });
}
