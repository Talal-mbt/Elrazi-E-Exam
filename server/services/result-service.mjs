import { requirePermissions } from "../domain/rbac.mjs";

/**
 * Publication workflow. principal must come from verified server-side authentication.
 */
export function createResultService({ resultRepository }) {
  if (!resultRepository ||
      typeof resultRepository.publishExamResults !== "function" ||
      typeof resultRepository.listPublishedResultsForStudent !== "function") {
    throw new TypeError("A complete resultRepository is required.");
  }
  return {
    async publish({ principal, examinationId, scope }) {
      if (!principal?.staffId || !Array.isArray(principal.assignments)) {
        const error = new Error("AUTHENTICATION_REQUIRED");
        error.code = "AUTHENTICATION_REQUIRED";
        throw error;
      }
      const auth = requirePermissions({
        assignments: principal.assignments,
        permissions: ["result.publish"],
        collegeId: scope?.collegeId ?? null,
        departmentId: scope?.departmentId ?? null
      });
      if (!auth.allowed) {
        const error = new Error("FORBIDDEN");
        error.code = "FORBIDDEN";
        throw error;
      }
      return resultRepository.publishExamResults({
        examinationId, publishedBy: principal.staffId
      });
    },

    async studentResults({ principal, studentId }) {
      if (!principal?.studentId || principal.studentId !== studentId) {
        const error = new Error("FORBIDDEN");
        error.code = "FORBIDDEN";
        throw error;
      }
      return resultRepository.listPublishedResultsForStudent({ studentId: principal.studentId });
    }
  };
}
