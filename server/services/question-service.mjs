import { requirePermissions } from "../domain/rbac.mjs";

export function createQuestionService({ questionRepository }) {
  if (!questionRepository ||
      typeof questionRepository.getCourseScope !== "function" ||
      typeof questionRepository.getQuestionScope !== "function" ||
      typeof questionRepository.listForCourse !== "function") {
    throw new TypeError("A questionRepository with trusted scope lookups and course listing is required.");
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
    async list({ principal, courseId, limit = 50, offset = 0 }) {
      const scope = await questionRepository.getCourseScope({ courseId });
      if (!scope) throw Object.assign(new Error("COURSE_NOT_FOUND"), { code: "COURSE_NOT_FOUND" });
      authorize(principal, "question.read", scope);
      const safeLimit = Math.max(1, Math.min(100, Number.isInteger(limit) ? limit : 50));
      const safeOffset = Math.max(0, Math.min(1000000, Number.isInteger(offset) ? offset : 0));
      return questionRepository.listForCourse({ courseId, limit: safeLimit, offset: safeOffset });
    },
    async create({ principal, courseId, draft }) {
      const scope = await questionRepository.getCourseScope({ courseId });
      if (!scope) throw Object.assign(new Error("COURSE_NOT_FOUND"), { code: "COURSE_NOT_FOUND" });
      authorize(principal, "question.write", scope);
      return questionRepository.createDraft({ courseId, createdBy: principal.staffId, draft });
    },
    async bulkCreateDrafts({ principal, courseId, sourceFilename, drafts }) {
      const scope = await questionRepository.getCourseScope({ courseId });
      if (!scope) throw Object.assign(new Error("COURSE_NOT_FOUND"), { code: "COURSE_NOT_FOUND" });
      authorize(principal, "question.import", scope);
      if (typeof questionRepository.createBulkDrafts !== "function") {
        throw Object.assign(new Error("QUESTION_IMPORT_NOT_CONFIGURED"), { code: "QUESTION_IMPORT_NOT_CONFIGURED" });
      }
      return questionRepository.createBulkDrafts({
        courseId, createdBy: principal.staffId, sourceFilename, drafts
      });
    },
    async updateDraft({ principal, questionId, draft, reason }) {
      if (typeof questionRepository.updateDraft !== "function") throw Object.assign(new Error("QUESTION_EDIT_NOT_CONFIGURED"), { code: "QUESTION_EDIT_NOT_CONFIGURED" });
      const scope = await questionRepository.getQuestionScope({ questionId });
      if (!scope) throw Object.assign(new Error("QUESTION_NOT_FOUND"), { code: "QUESTION_NOT_FOUND" });
      authorize(principal, "question.write", scope);
      return questionRepository.updateDraft({ questionId, staffId: principal.staffId, draft, reason });
    },
    async retire({ principal, questionId, reason }) {
      if (typeof questionRepository.retire !== "function") throw Object.assign(new Error("QUESTION_RETIRE_NOT_CONFIGURED"), { code: "QUESTION_RETIRE_NOT_CONFIGURED" });
      const scope = await questionRepository.getQuestionScope({ questionId });
      if (!scope) throw Object.assign(new Error("QUESTION_NOT_FOUND"), { code: "QUESTION_NOT_FOUND" });
      authorize(principal, "question.retire", scope);
      return questionRepository.retire({ questionId, staffId: principal.staffId, reason });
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
