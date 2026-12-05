import { requirePermissions } from "../domain/rbac.mjs";

export function createResultService({ resultRepository }) {
  if (!resultRepository ||
      typeof resultRepository.listResultsForAdmin !== "function" ||
      typeof resultRepository.getExamScope !== "function") {
    throw new TypeError("A resultRepository with administrative result reads and trusted exam scope lookup is required.");
  }
  return {
    async adminResults({ principal, examinationId }) {
      if (!principal?.staffId || !Array.isArray(principal.assignments)) {
        throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
      }
      const scope = await resultRepository.getExamScope({ examinationId });
      if (!scope) throw Object.assign(new Error("EXAM_NOT_FOUND"), { code: "EXAM_NOT_FOUND" });
      const auth = requirePermissions({
        assignments: principal.assignments,
        permissions: ["result.read"],
        collegeId: scope.college_id ?? null,
        departmentId: scope.department_id ?? null
      });
      if (!auth.allowed) throw Object.assign(new Error("FORBIDDEN"), { code: "FORBIDDEN" });
      return resultRepository.listResultsForAdmin({ examinationId });
    }
  };
}
