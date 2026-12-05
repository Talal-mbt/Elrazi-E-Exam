const parseTime = (value) => {
  if (value === null || value === undefined) return null;
  const parsed = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
};

/**
 * Server-side eligibility decision. The caller must load these facts from
 * trusted repositories; never pass client-submitted eligibility flags.
 */
export function evaluateExamEligibility(record, now = new Date()) {
  const reasons = [];
  if (!record || typeof record !== "object") {
    return { eligible: false, reasons: ["STUDENT_RECORD_NOT_FOUND"] };
  }

  if (record.identityStatus !== "APPROVED") reasons.push("IDENTITY_NOT_APPROVED");
  if (record.academicStatus !== "ACTIVE") reasons.push("ACADEMIC_STATUS_NOT_ACTIVE");
  if (record.courseRegistrationStatus !== "REGISTERED") reasons.push("COURSE_NOT_REGISTERED");
  if (record.examAssignmentStatus !== "ASSIGNED") reasons.push("EXAM_NOT_ASSIGNED");
  if (record.examStatus !== "OPEN" && record.examStatus !== "SCHEDULED") {
    reasons.push("EXAM_NOT_AVAILABLE");
  }

  const current = parseTime(now);
  const opens = parseTime(record.opensAt);
  const closes = parseTime(record.closesAt);
  if (!Number.isFinite(current)) reasons.push("INVALID_SERVER_TIME");
  if (opens === null || !Number.isFinite(opens)) reasons.push("INVALID_EXAM_OPEN_TIME");
  else if (Number.isFinite(current) && current < opens) reasons.push("EXAM_NOT_STARTED");
  if (closes === null || !Number.isFinite(closes)) reasons.push("INVALID_EXAM_CLOSE_TIME");
  else if (Number.isFinite(current) && current >= closes) reasons.push("EXAM_CLOSED");

  if (!Number.isInteger(record.maxAttempts) || record.maxAttempts < 1 ||
      !Number.isInteger(record.attemptsUsed) || record.attemptsUsed < 0) {
    reasons.push("INVALID_ATTEMPT_CONFIGURATION");
  } else if (record.attemptsUsed >= record.maxAttempts) {
    reasons.push("ATTEMPTS_EXHAUSTED");
  }

  return { eligible: reasons.length === 0, reasons };
}
