import { requirePermissions } from "../domain/rbac.mjs";

/** Authorization-aware identity review service; scope is always loaded from the repository. */
export function createIdentityReviewService({ identityRepository }) {
  if (!identityRepository ||
      typeof identityRepository.decideCase !== "function" ||
      typeof identityRepository.getCaseScope !== "function" ||
      typeof identityRepository.listReviewQueue !== "function") {
    throw new TypeError("identityRepository must provide trusted case scope and decision methods.");
  }
  return {
    async listCases({ principal, limit = 25, offset = 0 }) {
      if (!principal?.staffId || !Array.isArray(principal.assignments)) {
        throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
      }
      if (!Number.isInteger(limit) || limit < 1 || limit > 100 ||
          !Number.isInteger(offset) || offset < 0 || offset > 100000) {
        throw Object.assign(new Error("INVALID_PAGINATION"), { code: "INVALID_PAGINATION" });
      }
      const result = await identityRepository.listReviewQueue({ staffId: principal.staffId, limit, offset });
      const items = result.items.filter((item) => requirePermissions({
        assignments: principal.assignments,
        permissions: ["identity.case.review"],
        collegeId: item.collegeId,
        departmentId: item.departmentId
      }).allowed).map(({ caseId, studentNumber, status, submittedAt }) => ({
        caseId, studentNumber, status, submittedAt
      }));
      return { items, limit, offset, hasMore: result.hasMore };
    },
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
