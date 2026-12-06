import { randomBytes } from "node:crypto";
import { hasPermission } from "../domain/rbac.mjs";
const fail = (code) => Object.assign(new Error(code), { code });

export function createStaffDirectoryService({ staffRepository, passwordHasher = null, randomBytesImpl = randomBytes }) {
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
          assignmentId: a.assignmentId, roleCode: a.roleCode, collegeId: a.collegeId, departmentId: a.departmentId,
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


    /**
     * Provisions a staff identity and its first least-privilege role in one request transaction.
     * The temporary password is returned once; only its Argon2id hash is persisted.
     */
    async createAccount({ principal, displayName, email = null, loginIdentifier, roleCode,
      collegeId = null, departmentId = null, requestId = null }) {
      if (!principal?.staffId || principal.type !== "STAFF" || !Array.isArray(principal.assignments)) {
        throw fail("AUTHENTICATION_REQUIRED");
      }
      const name = typeof displayName === "string" ? displayName.trim() : "";
      const emailProvided = email !== null && email !== undefined;
      const mail = typeof email === "string" ? email.trim() : null;
      const identifier = typeof loginIdentifier === "string" ? loginIdentifier.trim() : "";
      if (!name || name.length > 160 ||
          (emailProvided && typeof email !== "string") ||
          (mail !== null && (mail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail))) ||
          !identifier || identifier.length > 128 || /[\u0000-\u0020\u007f]/.test(identifier) ||
          typeof roleCode !== "string" || !/^[A-Z][A-Z0-9_]{1,79}$/.test(roleCode) ||
          (collegeId !== null && !/^[0-9a-f-]{36}$/i.test(collegeId)) ||
          (departmentId !== null && !/^[0-9a-f-]{36}$/i.test(departmentId)) ||
          (departmentId !== null && collegeId === null) ||
          (requestId !== null && (typeof requestId !== "string" || requestId.length > 128))) {
        throw fail("INVALID_STAFF_ACCOUNT");
      }
      if (typeof passwordHasher?.hash !== "function" || typeof randomBytesImpl !== "function" ||
          typeof staffRepository.createStaffAccount !== "function" ||
          typeof staffRepository.getRolePermissions !== "function") {
        throw fail("STAFF_ACCOUNT_CREATE_UNAVAILABLE");
      }
      const scope = { collegeId, departmentId };
      if (!hasPermission({ assignments: principal.assignments, permission: "staff.manage", ...scope }) ||
          !hasPermission({ assignments: principal.assignments, permission: "staff.roles.manage", ...scope })) {
        throw fail("FORBIDDEN");
      }
      const role = await staffRepository.getRolePermissions(roleCode);
      if (!role || !Array.isArray(role.permissions) || role.permissions.length === 0) {
        throw fail("STAFF_ROLE_NOT_FOUND");
      }
      const protectedPermissions = new Set(["security.admin", "staff.manage", "staff.roles.manage"]);
      if (role.permissions.some((permission) => protectedPermissions.has(permission))) {
        throw fail("PROTECTED_STAFF_ROLE");
      }
      if (!role.permissions.every((permission) =>
        hasPermission({ assignments: principal.assignments, permission, ...scope })
      )) {
        throw fail("STAFF_ROLE_NOT_ASSIGNABLE");
      }
      const actorPermissions = [...new Set(principal.assignments.flatMap((assignment) =>
        (Array.isArray(assignment.permissions) ? assignment.permissions : [])
          .filter((permission) => hasPermission({ assignments: [assignment], permission, ...scope }))
      ))];
      const temporaryPassword = randomBytesImpl(24).toString("base64url");
      const passwordHash = await passwordHasher.hash(temporaryPassword);
      let created;
      try {
        created = await staffRepository.createStaffAccount({
          actorStaffId: principal.staffId,
          displayName: name,
          email: mail || null,
          loginIdentifier: identifier,
          passwordHash,
          roleCode,
          ...scope,
          actorPermissions,
          requestId
        });
      } catch (error) {
        if (error?.code === "23505" && error?.constraint === "uq_identity_accounts_login") {
          throw fail("STAFF_LOGIN_IDENTIFIER_EXISTS");
        }
        throw error;
      }
      return {
        ...created,
        loginIdentifier: identifier,
        temporaryPassword,
        passwordChangeRequired: true,
        mfaEnrollmentRequired: true
      };
    },

    async assignRole({ principal, targetStaffId, roleCode, collegeId = null, departmentId = null, requestId = null }) {
      if (!principal?.staffId || principal.type !== "STAFF" || !Array.isArray(principal.assignments)) {
        throw fail("AUTHENTICATION_REQUIRED");
      }
      if (typeof targetStaffId !== "string" || !/^[0-9a-f-]{36}$/i.test(targetStaffId) ||
          targetStaffId === principal.staffId) throw fail(targetStaffId === principal.staffId ? "SELF_ROLE_ASSIGNMENT_NOT_ALLOWED" : "INVALID_STAFF_ID");
      if (typeof roleCode !== "string" || !/^[A-Z][A-Z0-9_]{1,79}$/.test(roleCode)) throw fail("INVALID_STAFF_ROLE");
      if ((collegeId !== null && !/^[0-9a-f-]{36}$/i.test(collegeId)) ||
          (departmentId !== null && !/^[0-9a-f-]{36}$/i.test(departmentId)) ||
          (departmentId !== null && collegeId === null)) throw fail("INVALID_STAFF_SCOPE");
      if (!hasPermission({ assignments: principal.assignments, permission: "staff.roles.manage", collegeId, departmentId })) {
        throw fail("FORBIDDEN");
      }
      if (typeof staffRepository.getRolePermissions !== "function" ||
          typeof staffRepository.assignScopedRole !== "function") throw fail("STAFF_ROLE_MANAGEMENT_UNAVAILABLE");
      const role = await staffRepository.getRolePermissions(roleCode);
      if (!role || !Array.isArray(role.permissions) || role.permissions.length === 0) throw fail("STAFF_ROLE_NOT_FOUND");
      const protectedPermissions = new Set(["security.admin", "staff.manage", "staff.roles.manage"]);
      if (role.permissions.some((permission) => protectedPermissions.has(permission))) throw fail("PROTECTED_STAFF_ROLE");
      if (!role.permissions.every((permission) => hasPermission({ assignments: principal.assignments, permission, collegeId, departmentId }))) {
        throw fail("STAFF_ROLE_NOT_ASSIGNABLE");
      }
      const actorPermissions = [...new Set(principal.assignments.flatMap((assignment) =>
        (Array.isArray(assignment.permissions) ? assignment.permissions : [])
          .filter((permission) => hasPermission({ assignments: [assignment], permission, collegeId, departmentId }))
      ))];
      return staffRepository.assignScopedRole({
        actorStaffId: principal.staffId, targetStaffId, roleCode, collegeId, departmentId,
        actorPermissions, requestId
      });
    },

    async revokeRole({ principal, targetStaffId, assignmentId, requestId = null }) {
      if (!principal?.staffId || principal.type !== "STAFF" || !Array.isArray(principal.assignments)) throw fail("AUTHENTICATION_REQUIRED");
      if (targetStaffId === principal.staffId) throw fail("SELF_ROLE_ASSIGNMENT_NOT_ALLOWED");
      if (typeof targetStaffId !== "string" || !/^[0-9a-f-]{36}$/i.test(targetStaffId) ||
          typeof assignmentId !== "string" || !/^[0-9a-f-]{36}$/i.test(assignmentId)) throw fail("INVALID_STAFF_ROLE_ASSIGNMENT");
      if (typeof staffRepository.getScopedRoleAssignment !== "function" ||
          typeof staffRepository.revokeScopedRole !== "function") throw fail("STAFF_ROLE_MANAGEMENT_UNAVAILABLE");
      const assignment = await staffRepository.getScopedRoleAssignment({ targetStaffId, assignmentId });
      if (!assignment) throw fail("STAFF_ROLE_ASSIGNMENT_NOT_FOUND");
      const scope = { collegeId: assignment.collegeId, departmentId: assignment.departmentId };
      if (!hasPermission({ assignments: principal.assignments, permission: "staff.roles.manage", ...scope })) throw fail("FORBIDDEN");
      const protectedPermissions = new Set(["security.admin", "staff.manage", "staff.roles.manage"]);
      if (assignment.permissions.some((permission) => protectedPermissions.has(permission))) throw fail("PROTECTED_STAFF_ROLE");
      if (!assignment.permissions.every((permission) => hasPermission({ assignments: principal.assignments, permission, ...scope }))) {
        throw fail("STAFF_ROLE_NOT_ASSIGNABLE");
      }
      const actorPermissions = [...new Set(principal.assignments.flatMap((item) =>
        (Array.isArray(item.permissions) ? item.permissions : [])
          .filter((permission) => hasPermission({ assignments: [item], permission, ...scope }))
      ))];
      return staffRepository.revokeScopedRole({ actorStaffId: principal.staffId, targetStaffId, assignmentId, actorPermissions, requestId });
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
      const roles = await staffRepository.listRoleCatalog();
      const protectedPermissions = new Set(["security.admin", "staff.manage", "staff.roles.manage"]);
      const scopes = managerAssignments.map(({ collegeId = null, departmentId = null }) => ({ collegeId, departmentId }));
      return roles.filter((role) =>
        Array.isArray(role.permissions) && role.permissions.length > 0 &&
        !role.permissions.some((permission) => protectedPermissions.has(permission)) &&
        scopes.some((scope) => role.permissions.every((permission) =>
          hasPermission({ assignments: managerAssignments, permission, ...scope })
        ))
      ).map((role) => ({
        roleCode: role.roleCode, name: role.name, description: role.description,
        permissions: role.permissions
      }));
    }
  });
}
