import { requirePermissions } from "../domain/rbac.mjs";

/** principal must be populated by trusted authentication middleware, never request JSON. */
export function createAttemptService({ attemptRepository, eligibilityService }) {
  if (!attemptRepository || !eligibilityService) throw new TypeError("attemptRepository and eligibilityService are required.");
  return {
    async start({ principal, examinationId, now }) {
      if (!principal?.studentId) throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
      const eligibility = await eligibilityService.check({ studentId: principal.studentId, examinationId, now });
      if (!eligibility.eligible) throw Object.assign(new Error("STUDENT_NOT_ELIGIBLE"), { code: "STUDENT_NOT_ELIGIBLE", reasons: eligibility.reasons });
      return attemptRepository.startAttempt({ studentId: principal.studentId, examinationId, now });
    },
    async answer({ principal, attemptId, questionId, selectedOptionKey, flagged = false, clientEventId, now }) {
      if (!principal?.studentId) throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
      return attemptRepository.saveAnswer({ attemptId, studentId: principal.studentId, questionId, selectedOptionKey, flagged, clientEventId, now });
    },
    async submit({ principal, attemptId, now }) {
      if (!principal?.studentId) throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
      return attemptRepository.submitAttempt({ attemptId, studentId: principal.studentId, now });
    },
    async grade({ principal, attemptId }) {
      if (!principal?.staffId || !Array.isArray(principal.assignments)) throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
      const auth = requirePermissions({ assignments: principal.assignments, permissions: ["exam.grade"] });
      if (!auth.allowed) throw Object.assign(new Error("FORBIDDEN"), { code: "FORBIDDEN" });
      return attemptRepository.gradeSubmittedAttempt({ attemptId, gradedBy: principal.staffId });
    }
  };
}
