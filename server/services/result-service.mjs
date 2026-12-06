import { requirePermissions } from "../domain/rbac.mjs";

const fail = (code) => Object.assign(new Error(code), { code });

export function createResultService({ resultRepository, attemptRepository = null }) {
  if (!resultRepository ||
      typeof resultRepository.listResultsForAdmin !== "function" ||
      typeof resultRepository.getExamScope !== "function") {
    throw new TypeError("A resultRepository with administrative result reads and trusted exam scope lookup is required.");
  }
  const staffScope = async ({ principal, examinationId, permission }) => {
    if (!principal?.staffId || !Array.isArray(principal.assignments)) throw fail("AUTHENTICATION_REQUIRED");
    const scope = await resultRepository.getExamScope({ examinationId });
    if (!scope) throw fail("EXAM_NOT_FOUND");
    const auth = requirePermissions({
      assignments: principal.assignments, permissions: [permission],
      collegeId: scope.college_id ?? null, departmentId: scope.department_id ?? null
    });
    if (!auth.allowed) throw fail("FORBIDDEN");
  };

  return {
    async adminResults({ principal, examinationId }) {
      await staffScope({ principal, examinationId, permission: "result.read" });
      return resultRepository.listResultsForAdmin({ examinationId });
    },

    async gradePending({ principal, examinationId, limit = 250 }) {
      await staffScope({ principal, examinationId, permission: "exam.grade" });
      if (!attemptRepository || typeof attemptRepository.listPendingForExamination !== "function" ||
          typeof attemptRepository.gradeSubmittedAttempt !== "function") throw fail("BULK_GRADING_UNAVAILABLE");
      const pending = await attemptRepository.listPendingForExamination({ examinationId, limit });
      let graded = 0;
      for (const attemptId of pending.attemptIds) {
        try {
          await attemptRepository.gradeSubmittedAttempt({ attemptId, gradedBy: principal.staffId });
          graded++;
        } catch (error) {
          if (error?.code !== "ATTEMPT_NOT_READY_FOR_GRADING") throw error;
        }
      }
      const remaining = await attemptRepository.listPendingForExamination({ examinationId, limit: 1 });
      return { graded, remaining: remaining.remaining };
    },

    async publish({ principal, examinationId }) {
      await staffScope({ principal, examinationId, permission: "result.publish" });
      return resultRepository.publishResults({ examinationId, publishedBy: principal.staffId });
    },

    async studentResults({ principal }) {
      if (principal?.type !== "STUDENT" || !principal.studentId) throw fail("STUDENT_AUTHENTICATION_REQUIRED");
      if (typeof resultRepository.listPublishedResultsForStudent !== "function") throw fail("STUDENT_RESULTS_UNAVAILABLE");
      return resultRepository.listPublishedResultsForStudent({ studentId: principal.studentId });
    }
  };
}
