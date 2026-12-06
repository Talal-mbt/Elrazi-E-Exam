import { describe, expect, it } from "vitest";
import { parseQuestionImportCsv } from "./question-csv";

const header = "question_text,option_A,option_B,option_C,option_D,option_E,correct_option_key,explanation,source_reference";

describe("question CSV import parser", () => {
  it("parses quoted commas, escaped quotes, Arabic text and optional fifth option", () => {
    const csv = header + "\n" +
      '"A clinical question, with detail?","First, option","Second option","Third option","Fourth option","Fifth option",E,"An explanation with ""quoted"" text","Reference, page 12"\n';
    const [draft] = parseQuestionImportCsv(csv);
    expect(draft.questionText).toBe("A clinical question, with detail?");
    expect(draft.options).toHaveLength(5);
    expect(draft.correctOptionKey).toBe("E");
    expect(draft.explanation).toBe('An explanation with "quoted" text');
    expect(draft.sourceReference).toBe("Reference, page 12");
  });

  it("accepts CRLF, BOM and four-option rows", () => {
    const csv = "\uFEFF" + header + "\r\n" +
      '"ما التشخيص؟",A,B,C,D,,A,شرح مختصر,مرجع 1\r\n';
    const [draft] = parseQuestionImportCsv(csv);
    expect(draft.questionText).toBe("ما التشخيص؟");
    expect(draft.options).toHaveLength(4);
  });

  it("rejects missing required columns and malformed quotes", () => {
    expect(() => parseQuestionImportCsv("question_text,option_A\nQ,A")).toThrow("CSV_MISSING_COLUMNS");
    expect(() => parseQuestionImportCsv(header + '\n"unfinished,A,B,C,D,,A,,ref')).toThrow("CSV_UNCLOSED_QUOTE");
  });

  it("rejects duplicate headers, oversized files and more than 500 rows", () => {
    expect(() => parseQuestionImportCsv(header + ",option_a\n")).toThrow("CSV_DUPLICATE_HEADERS");
    expect(() => parseQuestionImportCsv("x".repeat(4_000_001))).toThrow("CSV_FILE_SIZE_INVALID");
    const rows = Array.from({ length: 501 }, () => '"Question stem long enough?",A,B,C,D,,A,,Reference').join("\n");
    expect(() => parseQuestionImportCsv(header + "\n" + rows)).toThrow("CSV_ROW_LIMIT_EXCEEDED");
  });
});
