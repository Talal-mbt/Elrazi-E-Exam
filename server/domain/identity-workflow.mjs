const transitions = {
  PENDING: new Set(["IN_REVIEW"]),
  IN_REVIEW: new Set(["APPROVED", "REJECTED", "NEEDS_RESUBMISSION"]),
  NEEDS_RESUBMISSION: new Set(["PENDING"]),
  APPROVED: new Set(),
  REJECTED: new Set()
};

export function validateIdentityDecision({ currentStatus, nextStatus, reviewerId, studentId = null, reason = "" }) {
  if (!reviewerId) return { valid: false, code: "REVIEWER_REQUIRED" };
  if (!Object.hasOwn(transitions, currentStatus) || !transitions[currentStatus].has(nextStatus)) {
    return { valid: false, code: "INVALID_STATUS_TRANSITION" };
  }
  if (nextStatus === "APPROVED" && !studentId) {
    return { valid: false, code: "STUDENT_LINK_REQUIRED" };
  }
  if ((nextStatus === "REJECTED" || nextStatus === "NEEDS_RESUBMISSION") && String(reason).trim().length < 5) {
    return { valid: false, code: "DECISION_REASON_REQUIRED" };
  }
  return { valid: true, code: "OK" };
}

export function identityActionForStatus(nextStatus) {
  return ({
    IN_REVIEW: "OPENED",
    APPROVED: "APPROVED",
    REJECTED: "REJECTED",
    NEEDS_RESUBMISSION: "RESUBMISSION_REQUESTED",
    PENDING: "RESUBMISSION_RECEIVED"
  })[nextStatus] ?? null;
}
