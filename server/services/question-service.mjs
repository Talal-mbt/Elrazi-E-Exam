import { requirePermissions } from "../domain/rbac.mjs";

export function createQuestionService({ questionRepository }) {
  if (!questionRepository ||
      typeof questionRepository.getCourseScope !== "function" ||
      typeof questionRepository.getQuestionScope !== "function") {
    throw new TypeError("A questionRepository with trusted scope lookups is required.");
  }
  const authorize = (principal, permission, scope) => {
    if (!principal?.staffId || !Array.isArray(principal.assignments)) {
      throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
    }
    const auth = requirePermissions({
      assignments: principal.assignments,
      permissions: [permission],
      collegeId: scope.college_id ?? null,
      departmentId: scope.department_id ?? null
    });
    if (!auth.allowed) throw Object.assign(new Error("FORBIDDEN"), { code: "FORBIDDEN" });
  };
  return {
    async create({ principal, courseId, draft }) {
      const scope = await questionRepository.getCourseScope({ courseId });
      if (!scope) throw Object.assign(new Error("COURSE_NOT_FOUND"), { code: "COURSE_NOT_FOUND" });
      authorize(principal, "question.write", scope);
      return questionRepository.createDraft({ courseId, createdBy: principal.staffId, draft });
    },
    async submit({ principal, questionId }) {
      const scope = await questionRepository.getQuestionScope({ questionId });
      if (!scope) throw Object.assign(new Error("QUESTION_NOT_FOUND"), { code: "QUESTION_NOT_FOUND" });
      authorize(principal, "question.write", scope);
      return questionRepository.submitForReview({ questionId, staffId: principal.staffId });
    },
    async approve({ principal, questionId }) {
      const scope = await questionRepository.getQuestionScope({ questionId });
      if (!scope) throw Object.assign(new Error("QUESTION_NOT_FOUND"), { code: "QUESTION_NOT_FOUND" });
      authorize(principal, "question.approve", scope);
      return questionRepository.approve({ questionId, reviewerId: principal.staffId });
    }
  };
}
