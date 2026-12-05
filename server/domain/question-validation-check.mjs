import test from "node:test";
import assert from "node:assert/strict";
import { validateQuestionDraft } from "./question-validation.mjs";

const valid = {
  questionText: "Which structure carries oxygenated blood from the lungs?",
  options: [{key:"A",text:"Pulmonary artery"},{key:"B",text:"Pulmonary vein"},{key:"C",text:"Aorta"},{key:"D",text:"Vena cava"}],
  correctOptionKey: "B", sourceReference: "Original faculty-authored question"
};

test("accepts a complete sourced question", () => {
  const result = validateQuestionDraft(valid);
  assert.equal(result.valid, true);
  assert.equal(result.value.contentHash.length, 64);
});

test("rejects duplicate option keys and missing provenance", () => {
  const result = validateQuestionDraft({ ...valid, sourceReference: "", options: [valid.options[0], valid.options[0], ...valid.options.slice(2)] });
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("DUPLICATE_OPTION_KEY"));
  assert.ok(result.errors.includes("SOURCE_REFERENCE_REQUIRED"));
});

test("canonical content hash ignores whitespace and option order", () => {
  const first = validateQuestionDraft(valid).value.contentHash;
  const second = validateQuestionDraft({ ...valid, questionText: "Which   structure carries oxygenated blood from the lungs?", options: [...valid.options].reverse() }).value.contentHash;
  assert.equal(first, second);
});
