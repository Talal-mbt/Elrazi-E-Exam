import { requirePermissions } from "../domain/rbac.mjs";

export function createStudentAdminService({ studentRepository }) {
  if (!studentRepository || typeof studentRepository.listScopedStudents !== "function") {
    throw new TypeError("studentRepository.listScopedStudents is required.");
  }
  return {
    async getRecord({ principal, studentId }) {
      if (!principal?.staffId || !Array.isArray(principal.assignments)) {
        throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
      }
      if (typeof studentId !== "string" || !/^[0-9a-f-]{36}$/i.test(studentId)) {
        throw Object.assign(new Error("INVALID_STUDENT_ID"), { code: "INVALID_STUDENT_ID" });
      }
      const record = await studentRepository.getScopedStudentRecord({ staffId: principal.staffId, studentId });
      if (!record) throw Object.assign(new Error("STUDENT_RECORD_NOT_FOUND"), { code: "STUDENT_RECORD_NOT_FOUND" });
      const authorization = requirePermissions({
        assignments: principal.assignments,
        permissions: ["student.read"],
        collegeId: record.collegeId ?? null,
        departmentId: record.departmentId ?? null
      });
      if (!authorization.allowed) throw Object.assign(new Error("FORBIDDEN"), { code: "FORBIDDEN" });
      const { collegeId, departmentId, ...safeRecord } = record;
      let canManage = false;
      if (typeof studentRepository.getStudentManagementScope === "function") {
        const manageScope = await studentRepository.getStudentManagementScope({ staffId: principal.staffId, studentId });
        canManage = Boolean(manageScope && requirePermissions({
          assignments: principal.assignments, permissions: ["student.manage"],
          collegeId: manageScope.college_id ?? null, departmentId: manageScope.department_id ?? null
        }).allowed);
      }
      return { ...safeRecord, canManage };
    },
    async recordLifecycleEvent({ principal, studentId, eventType, effectiveOn, reasonCode, reason, targetCohortId = null }) {
      if (!principal?.staffId || !Array.isArray(principal.assignments)) {
        throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
      }
      if (typeof studentRepository.getStudentManagementScope !== "function" ||
          typeof studentRepository.applyLifecycleEvent !== "function") {
        throw Object.assign(new Error("STUDENT_LIFECYCLE_NOT_CONFIGURED"), { code: "STUDENT_LIFECYCLE_NOT_CONFIGURED" });
      }
      const scope = await studentRepository.getStudentManagementScope({ staffId: principal.staffId, studentId });
      if (!scope) throw Object.assign(new Error("STUDENT_RECORD_NOT_FOUND"), { code: "STUDENT_RECORD_NOT_FOUND" });
      const authorization = requirePermissions({
        assignments: principal.assignments, permissions: ["student.manage"],
        collegeId: scope.college_id ?? null, departmentId: scope.department_id ?? null
      });
      if (!authorization.allowed) throw Object.assign(new Error("FORBIDDEN"), { code: "FORBIDDEN" });
      return studentRepository.applyLifecycleEvent({
        staffId: principal.staffId, studentId, eventType, effectiveOn, reasonCode, reason, targetCohortId
      });
    },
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
