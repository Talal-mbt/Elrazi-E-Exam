import { requirePermissions } from "../domain/rbac.mjs";

/**
 * Authorization-aware identity review service.
 * principal must be created by trusted authentication middleware, never request JSON.
 */
export function createIdentityReviewService({ identityRepository }) {
  if (!identityRepository || typeof identityRepository.decideCase !== "function") {
    throw new TypeError("identityRepository.decideCase is required.");
  }
  return {
    async decide({ principal, scope, caseId, expectedStatus, nextStatus, studentId = null, reason = "" }) {
      if (!principal?.staffId || !Array.isArray(principal.assignments)) {
        const error = new Error("AUTHENTICATION_REQUIRED");
        error.code = "AUTHENTICATION_REQUIRED";
        throw error;
      }
      const auth = requirePermissions({
        assignments: principal.assignments,
        permissions: ["identity.case.review"],
        collegeId: scope?.collegeId ?? null,
        departmentId: scope?.departmentId ?? null
      });
      if (!auth.allowed) {
        const error = new Error("FORBIDDEN");
        error.code = "FORBIDDEN";
        throw error;
      }
      return identityRepository.decideCase({
        caseId, expectedStatus, nextStatus, reviewerId: principal.staffId, studentId, reason
      });
    }
  };
}
