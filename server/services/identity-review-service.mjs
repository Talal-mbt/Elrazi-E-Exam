import { requirePermissions } from "../domain/rbac.mjs";

/** Authorization-aware identity review service; scope is always loaded from the repository. */
export function createIdentityReviewService({ identityRepository }) {
  if (!identityRepository ||
      typeof identityRepository.decideCase !== "function" ||
      typeof identityRepository.getCaseScope !== "function") {
    throw new TypeError("identityRepository must provide trusted case scope and decision methods.");
  }
  return {
    async decide({ principal, caseId, expectedStatus, nextStatus, studentId = null, reason = "" }) {
      if (!principal?.staffId || !Array.isArray(principal.assignments)) {
        throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
      }
      const scope = await identityRepository.getCaseScope({ caseId });
      if (!scope) throw Object.assign(new Error("IDENTITY_CASE_NOT_FOUND"), { code: "IDENTITY_CASE_NOT_FOUND" });
      const auth = requirePermissions({
        assignments: principal.assignments,
        permissions: ["identity.case.review"],
        collegeId: scope.college_id ?? null,
        departmentId: scope.department_id ?? null
      });
      if (!auth.allowed) throw Object.assign(new Error("FORBIDDEN"), { code: "FORBIDDEN" });
      return identityRepository.decideCase({
        caseId, expectedStatus, nextStatus, reviewerId: principal.staffId, studentId, reason
      });
    }
  };
}
