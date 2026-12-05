export type Grade = "A" | "B" | "C" | "D" | "F";

const QUESTIONS_PER_EXAM = 200;
const MARKS_PER_CORRECT_ANSWER = 0.5;

export function calculateScore(correctAnswers: number, questionCount = QUESTIONS_PER_EXAM): number {
  if (!Number.isInteger(correctAnswers) || !Number.isInteger(questionCount)) {
    throw new TypeError("Question counts must be whole numbers.");
  }
  if (questionCount !== QUESTIONS_PER_EXAM) {
    throw new RangeError("Elrazi standard examinations contain exactly 200 questions.");
  }
  if (correctAnswers < 0 || correctAnswers > questionCount) {
    throw new RangeError("Correct answers must be between zero and the question count.");
  }
  return correctAnswers * MARKS_PER_CORRECT_ANSWER;
}

export function gradeForScore(score: number): Grade {
  if (!Number.isFinite(score) || score < 0 || score > 100) {
    throw new RangeError("Score must be between 0 and 100.");
  }
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 50) return "D";
  return "F";
}

export function formatTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return [hours, minutes, seconds].map((n) => String(n).padStart(2, "0")).join(":");
}

export function countAnswered(answers: Record<number, string>): number {
  return Object.values(answers).filter((value) => value.length > 0).length;
}
