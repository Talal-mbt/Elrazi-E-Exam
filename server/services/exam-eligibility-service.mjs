import { evaluateExamEligibility } from "../domain/exam-eligibility.mjs";

/**
 * Eligibility orchestration. studentId/examinationId must come from an
 * authenticated server-side principal and validated route input.
 */
export function createExamEligibilityService({ studentRepository, clock = () => new Date() }) {
  if (!studentRepository || typeof studentRepository.getExamEligibilityRecord !== "function") {
    throw new TypeError("studentRepository.getExamEligibilityRecord is required.");
  }

  return {
    async check({ studentId, examinationId }) {
      const record = await studentRepository.getExamEligibilityRecord({ studentId, examinationId });
      if (!record) return { eligible: false, reasons: ["STUDENT_OR_EXAM_NOT_FOUND"] };
      return evaluateExamEligibility(record, clock());
    }
  };
}
