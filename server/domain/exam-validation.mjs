export function validateExamDraft(input) {
  const errors = [];
  if (!input || typeof input !== "object") return { valid: false, errors: ["INVALID_INPUT"] };
  if (typeof input.courseOfferingId !== "string" || !input.courseOfferingId) errors.push("COURSE_OFFERING_REQUIRED");
  if (typeof input.title !== "string" || input.title.trim().length < 3 || input.title.length > 200) errors.push("INVALID_TITLE");
  if (input.questionCount !== 200) errors.push("QUESTION_COUNT_MUST_BE_200");
  const duration = input.durationSeconds ?? 7200;
  if (!Number.isInteger(duration) || duration < 60 || duration > 14400) errors.push("INVALID_DURATION");
  const attempts = input.maxAttempts ?? 1;
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 10) errors.push("INVALID_MAX_ATTEMPTS");
  if (!["RANDOM", "FIXED"].includes(input.selectionMode ?? "RANDOM")) errors.push("INVALID_SELECTION_MODE");
  const opens = input.opensAt ? new Date(input.opensAt) : null;
  const closes = input.closesAt ? new Date(input.closesAt) : null;
  if (opens && Number.isNaN(opens.getTime())) errors.push("INVALID_OPENS_AT");
  if (closes && Number.isNaN(closes.getTime())) errors.push("INVALID_CLOSES_AT");
  if (opens && closes && closes <= opens) errors.push("INVALID_EXAM_WINDOW");
  const ids = Array.isArray(input.questionIds) ? input.questionIds : [];
  if (input.selectionMode === "FIXED" && ids.length !== 200) errors.push("FIXED_EXAM_REQUIRES_200_QUESTIONS");
  if ((input.selectionMode ?? "RANDOM") === "RANDOM" && ids.length < 200) errors.push("RANDOM_POOL_REQUIRES_200_QUESTIONS");
  if (ids.length > 1000) errors.push("QUESTION_POOL_TOO_LARGE");
  if (new Set(ids).size !== ids.length) errors.push("DUPLICATE_QUESTION_IDS");
  return errors.length ? { valid: false, errors } : {
    valid: true, errors: [],
    value: {
      courseOfferingId: input.courseOfferingId, title: input.title.trim(),
      questionCount: 200, durationSeconds: duration, maxAttempts: attempts,
      selectionMode: input.selectionMode ?? "RANDOM",
      questionOrderRandomized: input.questionOrderRandomized !== false,
      optionOrderRandomized: input.optionOrderRandomized !== false,
      opensAt: opens?.toISOString() ?? null, closesAt: closes?.toISOString() ?? null,
      questionIds: ids
    }
  };
}
