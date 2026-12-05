import { requirePermissions } from "../domain/rbac.mjs";

export function createQuestionService({ questionRepository }) {
  if (!questionRepository) throw new TypeError("questionRepository is required.");
  return {
    async create({ principal, courseId, draft, scope }) {
      if (!principal?.staffId || !Array.isArray(principal.assignments)) throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
      const auth = requirePermissions({ assignments: principal.assignments, permissions: ["question.write"], collegeId: scope?.collegeId ?? null, departmentId: scope?.departmentId ?? null });
      if (!auth.allowed) throw Object.assign(new Error("FORBIDDEN"), { code: "FORBIDDEN" });
      return questionRepository.createDraft({ courseId, createdBy: principal.staffId, draft });
    },
    async submit({ principal, questionId }) {
      if (!principal?.staffId) throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
      return questionRepository.submitForReview({ questionId, staffId: principal.staffId });
    },
    async approve({ principal, questionId, scope }) {
      if (!principal?.staffId || !Array.isArray(principal.assignments)) throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
      const auth = requirePermissions({ assignments: principal.assignments, permissions: ["question.approve"], collegeId: scope?.collegeId ?? null, departmentId: scope?.departmentId ?? null });
      if (!auth.allowed) throw Object.assign(new Error("FORBIDDEN"), { code: "FORBIDDEN" });
      return questionRepository.approve({ questionId, reviewerId: principal.staffId });
    }
  };
}
