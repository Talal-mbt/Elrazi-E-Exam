import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { adminApi } from "../lib/api";
import "./AdminQuestionBank.css";

type QuestionRow = {
  id: string;
  course_id: string;
  question_text: string;
  options: Array<{ key: string; text: string }>;
  correct_option_key: string;
  explanation: string | null;
  source_reference: string | null;
  status: string;
  created_at: string;
  updated_at: string;
};

type Draft = {
  questionText: string;
  options: Array<{ key: string; text: string }>;
  correctOptionKey: string;
  explanation: string;
  sourceReference: string;
};

const blankDraft = (): Draft => ({
  questionText: "",
  options: [{ key: "A", text: "" }, { key: "B", text: "" }, { key: "C", text: "" }, { key: "D", text: "" }],
  correctOptionKey: "A",
  explanation: "",
  sourceReference: ""
});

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

function parseQuestionImportCsv(source: string): Draft[] {
  const rows = parseCsvRecords(source);
  if (rows.length < 2) throw new Error("CSV_NO_QUESTION_ROWS");
  const headers = rows[0].map(value => value.trim().toLowerCase().replace(/^\uFEFF/, ""));
  const required = ["question_text", "option_a", "option_b", "option_c", "option_d", "correct_option_key", "source_reference"];
  const missing = required.filter(name => !headers.includes(name));
  if (missing.length) throw new Error("CSV_MISSING_COLUMNS: " + missing.join(", "));
  const index = new Map(headers.map((name, position) => [name, position]));
  const drafts = rows.slice(1).map((values, rowIndex) => {
    if (values.length > headers.length) throw new Error("CSV_EXTRA_COLUMNS_AT_ROW_" + (rowIndex + 2));
    const value = (name: string) => values[index.get(name) ?? -1]?.trim() ?? "";
    const options = ["A", "B", "C", "D", "E"].map(key => ({ key, text: value("option_" + key.toLowerCase()) }))
      .filter((option, position) => position < 4 || option.text.length > 0);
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

type Props = { courseId: string };

export default function AdminQuestionBank({ courseId }: Props) {
  const [items, setItems] = useState<QuestionRow[]>([]);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("ALL");
  const [draft, setDraft] = useState<Draft>(blankDraft);
  const [editing, setEditing] = useState<string | null>(null);
  const [showEditor, setShowEditor] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState("");
  const [possibleDuplicates, setPossibleDuplicates] = useState<Array<{ id: string; course_id: string }>>([]);
  const [showImport, setShowImport] = useState(false);
  const [importFilename, setImportFilename] = useState("");
  const [importDrafts, setImportDrafts] = useState<Draft[]>([]);
  const [importFailure, setImportFailure] = useState("");
  const [importBusy, setImportBusy] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    setFailure("");
    try {
      const result = await adminApi.listQuestions(courseId, page);
      setItems(result.items as QuestionRow[]);
      setTotal(result.total);
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "QUESTION_LIST_FAILED");
    } finally {
      setLoading(false);
    }
  }, [courseId, page]);

  useEffect(() => { void refresh(); }, [refresh]);

  const visible = useMemo(() => items.filter((item) =>
    (status === "ALL" || item.status === status) &&
    [item.id, item.question_text, item.source_reference].join(" ").toLowerCase().includes(query.toLowerCase())
  ), [items, query, status]);

  const beginCreate = () => {
    setEditing(null);
    setDraft(blankDraft());
    setShowEditor(true);
  };
  const beginEdit = (question: QuestionRow) => {
    setEditing(question.id);
    setDraft({
      questionText: question.question_text,
      options: question.options.map((option) => ({ ...option })),
      correctOptionKey: question.correct_option_key,
      explanation: question.explanation ?? "",
      sourceReference: question.source_reference ?? ""
    });
    setShowEditor(true);
  };
  const updateOption = (index: number, value: string) => {
    setDraft((current) => ({ ...current, options: current.options.map((option, i) => i === index ? { ...option, text: value } : option) }));
  };
  const setOptionCount = (count: number) => {
    setDraft((current) => ({
      ...current,
      options: Array.from({ length: count }, (_, index) => current.options[index] ?? { key: String.fromCharCode(65 + index), text: "" }),
      correctOptionKey: current.options.slice(0, count).some((option) => option.key === current.correctOptionKey) ? current.correctOptionKey : "A"
    }));
  };
  const saveDraft = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setFailure("");
    setMessage("");
    setPossibleDuplicates([]);
    try {
      if (editing) await adminApi.updateQuestion(editing, draft);
      else {
        const created = await adminApi.createQuestion(courseId, draft);
        setPossibleDuplicates(created.possibleDuplicates ?? []);
      }
      setShowEditor(false);
      setMessage(editing ? "Draft revision saved and versioned." : "Question draft created.");
      await refresh();
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "QUESTION_SAVE_FAILED");
    } finally {
      setSaving(false);
    }
  };
  const readImportFile = async (file?: File) => {
    setImportFailure("");
    setImportDrafts([]);
    setImportFilename("");
    if (!file) return;
    if (file.size > 4_000_000) {\n      setImportFailure("CSV file is too large. Maximum size is 4 MB per import.");\n      return;\n    }\n    if (!file.name.toLowerCase().endsWith(".csv")) {
      setImportFailure("Please choose a UTF-8 CSV file. Excel workbooks must be exported as CSV first.");
      return;
    }
    try {
      const parsed = parseQuestionImportCsv(await file.text());
      setImportFilename(file.name);
      setImportDrafts(parsed);
    } catch (cause) {
      setImportFailure(cause instanceof Error ? cause.message : "QUESTION_CSV_PARSE_FAILED");
    }
  };

  const submitImport = async () => {
    if (!importFilename || importDrafts.length === 0) return;
    setImportBusy(true);
    setImportFailure("");
    setFailure("");
    setMessage("");
    try {
      const result = await adminApi.bulkImportQuestions(courseId, {
        sourceFilename: "import-" + importFilename.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 110),
        drafts: importDrafts
      });
      setMessage(`Imported ${result.importedRows} question drafts in batch ${result.batchId.slice(0, 8).toUpperCase()}. Each draft must pass independent review before exam use.`);
      setShowImport(false);
      setImportDrafts([]);
      setImportFilename("");
      await refresh();
    } catch (cause) {
      setImportFailure(cause instanceof Error ? cause.message : "QUESTION_BULK_IMPORT_FAILED");
    } finally {
      setImportBusy(false);
    }
  };

  const action = async (questionId: string, kind: "submit" | "approve" | "retire") => {
    setFailure("");
    setMessage("");
    try {
      if (kind === "submit") await adminApi.submitQuestion(questionId);
      if (kind === "approve") await adminApi.approveQuestion(questionId);
      if (kind === "retire") await adminApi.retireQuestion(questionId, "Retired by authorized Control Center user");
      setMessage(kind === "submit" ? "Sent for independent review." : kind === "approve" ? "Question approved." : "Question retired.");
      await refresh();
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "QUESTION_ACTION_FAILED");
    }
  };

  return <section className="admin-qbank">
    <header className="admin-qbank-heading"><div><span>ELRAZI CONTROL CENTER</span><h2>Question Bank</h2><p>Manage sourced questions, independent review, approval and retirement.</p></div><div className="qbank-heading-actions"><button type="button" className="qbank-import-trigger" onClick={() => { setShowImport(true); setImportFailure(""); }}>Import CSV</button><button type="button" onClick={beginCreate}>＋ Add question</button></div></header>
    {message && <div className="qbank-message" role="status">{message}</div>}
    {failure && <div className="qbank-error" role="alert">{failure}</div>}
    {possibleDuplicates.length > 0 && <div className="qbank-warning" role="alert">Possible duplicate content detected. Review these existing records before approving: {possibleDuplicates.map((item) => item.id.slice(0, 8).toUpperCase()).join(", ")}.</div>}
    <div className="qbank-filters"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search question or source…" /><select value={status} onChange={(event) => setStatus(event.target.value)}><option value="ALL">All statuses</option><option value="DRAFT">Draft</option><option value="IN_REVIEW">In review</option><option value="APPROVED">Approved</option><option value="RETIRED">Retired</option></select><span>{total} total questions</span></div>
    {loading ? <div className="qbank-empty">Loading question bank…</div> : visible.length === 0 ? <div className="qbank-empty">No questions match this view.</div> : <div className="qbank-list">
      {visible.map((question) => <article className="qbank-card" key={question.id}>
        <div className="qbank-card-top"><strong>{question.id.slice(0, 8).toUpperCase()}</strong><span className={"qbank-status " + question.status.toLowerCase()}>{question.status.replace("_", " ")}</span></div>
        <h3>{question.question_text}</h3>
        <div className="qbank-options">{question.options.map((option) => <div key={option.key} className={option.key === question.correct_option_key ? "correct" : ""}><b>{option.key}.</b> {option.text}{option.key === question.correct_option_key && <small>Correct</small>}</div>)}</div>
        {question.explanation && <p className="qbank-explanation">{question.explanation}</p>}
        <p className="qbank-source">Source: {question.source_reference}</p>
        <div className="qbank-actions">
          {question.status === "DRAFT" && <><button onClick={() => beginEdit(question)}>Edit draft</button><button onClick={() => void action(question.id, "submit")}>Submit for review</button></>}
          {question.status === "IN_REVIEW" && <button onClick={() => void action(question.id, "approve")}>Approve</button>}
          {question.status !== "RETIRED" && <button className="retire" onClick={() => void action(question.id, "retire")}>Retire</button>}
        </div>
      </article>)}
    </div>}
    <footer className="qbank-pagination"><button disabled={page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}>Previous</button><span>Page {page + 1} · {Math.min(total, (page + 1) * 50)} of {total}</span><button disabled={(page + 1) * 50 >= total} onClick={() => setPage((value) => value + 1)}>Next</button></footer>
    {showImport && <div className="qbank-backdrop"><section className="qbank-editor qbank-import-editor">
      <div className="qbank-editor-title"><div><span>BULK QUESTION IMPORT</span><h2>Import question bank CSV</h2></div><button type="button" className="close" onClick={() => setShowImport(false)}>×</button></div>
      <p className="qbank-import-intro">Upload a UTF-8 CSV with one question per row. The server validates every row and commits the entire batch atomically. Duplicate or invalid rows reject the whole batch; no partial import is saved.</p>
      <div className="qbank-import-columns"><strong>Required columns</strong><code>question_text, option_A, option_B, option_C, option_D, correct_option_key, source_reference</code><strong>Optional columns</strong><code>option_E, explanation</code></div>
      <a className="qbank-template-link" download="elrazi-question-bank-template.csv" href="data:text/csv;charset=utf-8,question_text%2Coption_A%2Coption_B%2Coption_C%2Coption_D%2Coption_E%2Ccorrect_option_key%2Cexplanation%2Csource_reference%0A">Download CSV template</a>
      <label className="qbank-file-label">Choose CSV file<input type="file" accept=".csv,text/csv" onChange={event => void readImportFile(event.target.files?.[0])}/></label>
      {importFilename && <div className="qbank-import-preview"><strong>{importFilename}</strong><span>{importDrafts.length} question rows ready for validation</span><small>All imported questions will be saved as DRAFT. They are not usable in an examination until independently reviewed and approved.</small></div>}
      {importFailure && <div className="qbank-error" role="alert">{importFailure}</div>}
      <div className="qbank-editor-actions"><button type="button" className="cancel" onClick={() => setShowImport(false)}>Cancel</button><button type="button" disabled={importBusy || importDrafts.length === 0} onClick={() => void submitImport()}>{importBusy ? "Importing…" : `Validate and import ${importDrafts.length || ""} rows`}</button></div>
    </section></div>}
    {showEditor && <div className="qbank-backdrop"><form className="qbank-editor" onSubmit={saveDraft}>
      <div className="qbank-editor-title"><div><span>QUESTION AUTHORING</span><h2>{editing ? "Revise draft" : "Create question"}</h2></div><button type="button" className="close" onClick={() => setShowEditor(false)}>×</button></div>
      <label>Question text<textarea required minLength={10} maxLength={12000} value={draft.questionText} onChange={(event) => setDraft((value) => ({ ...value, questionText: event.target.value }))} /></label>
      <label>Number of options<select value={draft.options.length} onChange={(event) => setOptionCount(Number(event.target.value))}><option value={4}>4 options</option><option value={5}>5 options</option></select></label>
      <div className="qbank-option-editor">{draft.options.map((option, index) => <label key={option.key}><span>{option.key}</span><input required maxLength={2000} value={option.text} onChange={(event) => updateOption(index, event.target.value)} placeholder={"Option " + option.key} /><input aria-label={"Correct option " + option.key} type="radio" name="qbank-correct" checked={draft.correctOptionKey === option.key} onChange={() => setDraft((value) => ({ ...value, correctOptionKey: option.key }))} /></label>)}</div>
      <label>Explanation<textarea maxLength={12000} value={draft.explanation} onChange={(event) => setDraft((value) => ({ ...value, explanation: event.target.value }))} /></label>
      <label>Source reference<input required minLength={3} maxLength={1000} value={draft.sourceReference} onChange={(event) => setDraft((value) => ({ ...value, sourceReference: event.target.value }))} placeholder="Book, edition, page or guideline URL" /></label>
      <div className="qbank-editor-note">Drafts must be submitted and approved by a different authorized reviewer before use in an examination.</div>
      <div className="qbank-editor-actions"><button type="button" className="cancel" onClick={() => setShowEditor(false)}>Cancel</button><button type="submit" disabled={saving}>{saving ? "Saving…" : "Save draft"}</button></div>
    </form></div>}
  </section>;
}
