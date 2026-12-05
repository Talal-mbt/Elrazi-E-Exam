import { requirePermissions } from "../domain/rbac.mjs";

export function createResultService({ resultRepository }) {
  if (!resultRepository ||
      typeof resultRepository.publishExamResults !== "function" ||
      typeof resultRepository.listPublishedResultsForStudent !== "function" ||
      typeof resultRepository.getExamScope !== "function") {
    throw new TypeError("A complete resultRepository with trusted exam scope lookup is required.");
  }
  return {
    async publish({ principal, examinationId }) {
      if (!principal?.staffId || !Array.isArray(principal.assignments)) {
        throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
      }
      const scope = await resultRepository.getExamScope({ examinationId });
      if (!scope) throw Object.assign(new Error("EXAM_NOT_FOUND"), { code: "EXAM_NOT_FOUND" });
      const auth = requirePermissions({
        assignments: principal.assignments,
        permissions: ["result.publish"],
        collegeId: scope.college_id ?? null,
        departmentId: scope.department_id ?? null
      });
      if (!auth.allowed) throw Object.assign(new Error("FORBIDDEN"), { code: "FORBIDDEN" });
      return resultRepository.publishExamResults({ examinationId, publishedBy: principal.staffId });
    },
    async studentResults({ principal }) {
      if (principal?.type !== "STUDENT" || !principal.studentId) {
        throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
      }
      return resultRepository.listPublishedResultsForStudent({ studentId: principal.studentId });
    }
  };
}
