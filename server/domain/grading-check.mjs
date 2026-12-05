import test from "node:test";
import assert from "node:assert/strict";
import { gradeAttempt } from "./grading.mjs";

const questions = Array.from({ length: 200 }, (_, index) => ({
  id: `q-${index + 1}`,
  correctOptionKey: "A"
}));

test("grades from server-held answer keys at half a mark per correct answer", () => {
  const answers = Object.fromEntries(questions.slice(0, 50).map(q => [q.id, "A"]));
  assert.deepEqual(gradeAttempt({ questionSnapshot: questions, submittedAnswers: answers }), {
    questionCount: 200, correctAnswers: 50, incorrectOrUnanswered: 150, score: 25, grade: "F"
  });
});

test("applies the agreed grade bands and no negative marking", () => {
  const answers = Object.fromEntries(questions.slice(0, 180).map(q => [q.id, "A"]));
  assert.equal(gradeAttempt({ questionSnapshot: questions, submittedAnswers: answers }).grade, "A");
  assert.equal(gradeAttempt({ questionSnapshot: questions, submittedAnswers: {} }).score, 0);
});

test("rejects incomplete or duplicated server snapshots", () => {
  assert.throws(() => gradeAttempt({ questionSnapshot: questions.slice(0, 199), submittedAnswers: {} }), RangeError);
  const duplicate = [...questions];
  duplicate[1] = { ...duplicate[0] };
  assert.throws(() => gradeAttempt({ questionSnapshot: duplicate, submittedAnswers: {} }), /Duplicate/);
});

test("rejects client payloads that are not answer maps", () => {
  assert.throws(() => gradeAttempt({ questionSnapshot: questions, submittedAnswers: [] }), TypeError);
});
