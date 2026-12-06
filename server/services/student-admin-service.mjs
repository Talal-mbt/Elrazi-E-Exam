import { requirePermissions } from "../domain/rbac.mjs";

export function createStudentAdminService({ studentRepository }) {
  if (!studentRepository || typeof studentRepository.listScopedStudents !== "function") {
    throw new TypeError("studentRepository.listScopedStudents is required.");
  }
  return {
    async list({ principal, search = "", status = null, limit = 25, offset = 0 }) {
      if (!principal?.staffId || !Array.isArray(principal.assignments)) {
        throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
      }
      if (typeof search !== "string" || search.length > 120 ||
          (status !== null && !["PENDING", "ACTIVE", "SUSPENDED", "GRADUATED", "WITHDRAWN"].includes(status)) ||
          !Number.isInteger(limit) || limit < 1 || limit > 100 ||
          !Number.isInteger(offset) || offset < 0 || offset > 100000) {
        throw Object.assign(new Error("INVALID_STUDENT_DIRECTORY_QUERY"), { code: "INVALID_STUDENT_DIRECTORY_QUERY" });
      }
      const result = await studentRepository.listScopedStudents({
        staffId: principal.staffId, search: search.trim(), status, limit, offset
      });
      const items = result.items.filter((item) => requirePermissions({
        assignments: principal.assignments,
        permissions: ["student.read"],
        collegeId: item.collegeId ?? null,
        departmentId: item.departmentId ?? null
      }).allowed).map(({ collegeId, departmentId, ...safeRecord }) => safeRecord);
      return { items, limit, offset, hasMore: result.hasMore };
    }
  };
}
