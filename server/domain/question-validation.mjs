import { createHash } from "node:crypto";

export function validateQuestionDraft(input) {
  const errors = [];
  if (!input || typeof input !== "object") return { valid: false, errors: ["INVALID_INPUT"] };
  const stem = typeof input.questionText === "string" ? input.questionText.trim() : "";
  if (stem.length < 10 || stem.length > 12000) errors.push("QUESTION_TEXT_LENGTH");
  if (!Array.isArray(input.options) || input.options.length < 4 || input.options.length > 5) {
    errors.push("OPTIONS_COUNT");
  }
  const options = Array.isArray(input.options) ? input.options.map((option) => ({
    key: String(option?.key ?? "").trim(),
    text: String(option?.text ?? "").trim()
  })) : [];
  const keys = options.map((option) => option.key);
  if (options.some((option) => !option.key || !option.text || option.key.length > 16 || option.text.length > 2000)) errors.push("INVALID_OPTION");
  if (new Set(keys).size !== keys.length) errors.push("DUPLICATE_OPTION_KEY");
  if (typeof input.correctOptionKey !== "string" || !keys.includes(input.correctOptionKey)) errors.push("INVALID_CORRECT_OPTION");
  if (typeof input.sourceReference !== "string" || input.sourceReference.trim().length < 3 || input.sourceReference.length > 1000) errors.push("SOURCE_REFERENCE_REQUIRED");
  if (input.explanation != null && (typeof input.explanation !== "string" || input.explanation.length > 12000)) errors.push("INVALID_EXPLANATION");
  if (errors.length) return { valid: false, errors };

  const canonical = JSON.stringify({
    stem: stem.toLowerCase().replace(/\s+/g, " "),
    options: options.map((x) => ({ key: x.key, text: x.text.toLowerCase().replace(/\s+/g, " ") })).sort((a, b) => a.key.localeCompare(b.key))
  });
  const contentHash = createHash("sha256").update(canonical).digest("hex");
  return {
    valid: true,
    errors: [],
    value: {
      questionText: stem,
      options,
      correctOptionKey: input.correctOptionKey,
      explanation: input.explanation?.trim() ?? null,
      sourceReference: input.sourceReference.trim(),
      contentHash
    }
  };
}
