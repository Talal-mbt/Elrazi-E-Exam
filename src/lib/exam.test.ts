import { describe, expect, it } from "vitest";
import { calculateScore, countAnswered, formatTime, gradeForScore } from "./exam";

describe("Elrazi examination rules", () => {
  it("awards 0.5 marks per correct answer with no negative marking", () => {
    expect(calculateScore(0)).toBe(0);
    expect(calculateScore(50)).toBe(25);
    expect(calculateScore(100)).toBe(50);
    expect(calculateScore(200)).toBe(100);
  });

  it("rejects invalid answer counts", () => {
    expect(() => calculateScore(-1)).toThrow(RangeError);
    expect(() => calculateScore(201)).toThrow(RangeError);
    expect(() => calculateScore(1, 100)).toThrow(RangeError);
  });

  it("maps scores to the agreed grade bands", () => {
    expect(gradeForScore(90)).toBe("A");
    expect(gradeForScore(80)).toBe("B");
    expect(gradeForScore(70)).toBe("C");
    expect(gradeForScore(50)).toBe("D");
    expect(gradeForScore(49.5)).toBe("F");
  });

  it("formats the countdown as HH:MM:SS", () => {
    expect(formatTime(7200)).toBe("02:00:00");
    expect(formatTime(65)).toBe("00:01:05");
    expect(formatTime(-4)).toBe("00:00:00");
  });

  it("counts only selected answers", () => {
    expect(countAnswered({ 1: "A", 2: "", 3: "C" })).toBe(2);
  });
});
