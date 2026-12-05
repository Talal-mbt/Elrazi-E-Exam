const QUESTION_COUNT = 200;
const MARKS_PER_CORRECT = 0.5;

export function gradeAttempt({ questionSnapshot, submittedAnswers }) {
  if (!Array.isArray(questionSnapshot) || questionSnapshot.length !== QUESTION_COUNT) {
    throw new RangeError("A standard Elrazi examination must contain exactly 200 questions.");
  }
  if (!submittedAnswers || typeof submittedAnswers !== "object" || Array.isArray(submittedAnswers)) {
    throw new TypeError("submittedAnswers must be a question-keyed object.");
  }

  const seen = new Set();
  let correctAnswers = 0;
  for (const question of questionSnapshot) {
    if (!question || typeof question.id !== "string" || typeof question.correctOptionKey !== "string") {
      throw new TypeError("Every server question snapshot must contain an id and correctOptionKey.");
    }
    if (seen.has(question.id)) throw new Error("Duplicate question id in exam snapshot.");
    seen.add(question.id);
    if (submittedAnswers[question.id] === question.correctOptionKey) correctAnswers += 1;
  }

  const score = correctAnswers * MARKS_PER_CORRECT;
  const grade = score >= 90 ? "A" : score >= 80 ? "B" : score >= 70 ? "C" : score >= 50 ? "D" : "F";
  return {
    questionCount: QUESTION_COUNT,
    correctAnswers,
    incorrectOrUnanswered: QUESTION_COUNT - correctAnswers,
    score,
    grade
  };
}
