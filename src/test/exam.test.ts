import { describe, expect, it } from "vitest";
import { calculateScore, countAnswered, formatTime, gradeForScore } from "../lib/exam";

describe("Elrazi examination rules", () => {
  it("awards half a mark per correct answer with no negative marking", () => {
    expect(calculateScore(0)).toBe(0);
    expect(calculateScore(1)).toBe(0.5);
    expect(calculateScore(2)).toBe(1);
    expect(calculateScore(50)).toBe(25);
    expect(calculateScore(200)).toBe(100);
  });
  it("uses the agreed grade boundaries", () => {
    expect(gradeForScore(90)).toBe("A");
    expect(gradeForScore(89.5)).toBe("B");
    expect(gradeForScore(80)).toBe("B");
    expect(gradeForScore(70)).toBe("C");
    expect(gradeForScore(50)).toBe("D");
    expect(gradeForScore(49.5)).toBe("F");
  });
  it("formats the timer and counts selected answers", () => {
    expect(formatTime(7164)).toBe("01:59:24");
    expect(formatTime(-1)).toBe("00:00:00");
    expect(countAnswered({ 1: "A", 2: "", 3: "D" })).toBe(2);
  });
  it("rejects invalid scores", () => {
    expect(() => calculateScore(201)).toThrow(RangeError);
    expect(() => calculateScore(-1)).toThrow(RangeError);
    expect(() => gradeForScore(101)).toThrow(RangeError);
  });
});
