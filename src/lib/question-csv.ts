export type QuestionCsvDraft = {
  questionText: string;
  options: Array<{ key: string; text: string }>;
  correctOptionKey: string;
  explanation: string;
  sourceReference: string;
};

function parseCsvRecords(source: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') { field += '"'; index++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') {
      if (field.length) throw new Error("CSV_QUOTE_POSITION_INVALID");
      quoted = true;
    } else if (char === ",") {
      row.push(field); field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index++;
      row.push(field); field = "";
      if (row.some(value => value.trim() !== "")) rows.push(row);
      row = [];
    } else field += char;
  }
  if (quoted) throw new Error("CSV_UNCLOSED_QUOTE");
  row.push(field);
  if (row.some(value => value.trim() !== "")) rows.push(row);
  return rows;
}

export function parseQuestionImportCsv(source: string): QuestionCsvDraft[] {
  if (typeof source !== "string" || source.length > 4_000_000) throw new Error("CSV_FILE_SIZE_INVALID");
  const rows = parseCsvRecords(source);
  if (rows.length < 1) throw new Error("CSV_NO_QUESTION_ROWS");
  const headers = rows[0].map(value => value.trim().toLowerCase().replace(/^\uFEFF/, ""));
  if (new Set(headers).size !== headers.length) throw new Error("CSV_DUPLICATE_HEADERS");
  const required = ["question_text", "option_a", "option_b", "option_c", "option_d", "correct_option_key", "source_reference"];
  const missing = required.filter(name => !headers.includes(name));
  if (missing.length) throw new Error("CSV_MISSING_COLUMNS: " + missing.join(", "));
  if (rows.length < 2) throw new Error("CSV_NO_QUESTION_ROWS");
  const index = new Map(headers.map((name, position) => [name, position]));
  const drafts = rows.slice(1).map((values, rowIndex) => {
    if (values.length > headers.length) throw new Error("CSV_EXTRA_COLUMNS_AT_ROW_" + (rowIndex + 2));
    const value = (name: string) => values[index.get(name) ?? -1]?.trim() ?? "";
    const options = ["A", "B", "C", "D", "E"].map(key => ({
      key, text: value("option_" + key.toLowerCase())
    })).filter((option, position) => position < 4 || option.text.length > 0);
    return {
      questionText: value("question_text"),
      options,
      correctOptionKey: value("correct_option_key").toUpperCase(),
      explanation: value("explanation"),
      sourceReference: value("source_reference")
    };
  });
  if (drafts.length > 500) throw new Error("CSV_ROW_LIMIT_EXCEEDED: maximum 500 questions per import.");
  return drafts;
}
