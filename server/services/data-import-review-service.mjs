import { requirePermissions } from "../domain/rbac.mjs";

const fail = (code) => Object.assign(new Error(code), { code });

export function createDataImportReviewService({ importRepository }) {
  if (!importRepository || typeof importRepository.approveBatch !== "function" ||
      typeof importRepository.rejectBatch !== "function") {
    throw new TypeError("An import review repository is required.");
  }

  function authorize(principal) {
    if (!principal?.staffId || !Array.isArray(principal.assignments)) {
      throw fail("AUTHENTICATION_REQUIRED");
    }
    const result = requirePermissions({
      assignments: principal.assignments,
      permissions: ["data.import.approve"]
    });
    if (!result.allowed) throw fail("FORBIDDEN");
    return principal.staffId;
  }

  return {
    async approve({ principal, batchId, note = null }) {
      const reviewerId = authorize(principal);
      if (note !== null && (typeof note !== "string" || note.trim().length < 1 || note.length > 500)) {
        throw fail("INVALID_IMPORT_REVIEW_NOTE");
      }
      return importRepository.approveBatch({ batchId, reviewerId, note: note?.trim() ?? null });
    },
    async reject({ principal, batchId, reason }) {
      const reviewerId = authorize(principal);
      if (typeof reason !== "string" || reason.trim().length < 3 || reason.length > 500) {
        throw fail("IMPORT_REJECTION_REASON_REQUIRED");
      }
      return importRepository.rejectBatch({ batchId, reviewerId, reason: reason.trim() });
    }
  };
}
