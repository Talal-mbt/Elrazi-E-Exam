import { useEffect, useMemo, useState } from "react";
import { adminApi } from "../lib/api";
import "./AdminExamManager.css";

type Question = { id: string; question_text: string; status: string; options: Array<{ key: string; text: string }> };

type Props = { courseOfferingId: string; courseId: string; courseName?: string };

export default function AdminExamManager({ courseOfferingId, courseId, courseName }: Props) {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [selectionMode, setSelectionMode] = useState<"FIXED" | "RANDOM">("FIXED");
  const [maxAttempts, setMaxAttempts] = useState(1);
  const [randomizeQuestions, setRandomizeQuestions] = useState(true);
  const [randomizeOptions, setRandomizeOptions] = useState(true);
  const [opensAt, setOpensAt] = useState("");
  const [closesAt, setClosesAt] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exam, setExam] = useState<{ id: string; status?: string } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all(Array.from({ length: 20 }, (_, page) => adminApi.listQuestions(courseId, page)))
      .then((pages) => {
        if (!active) return;
        const unique = new Map<string, Question>();
        for (const page of pages) for (const item of page.items) if (item.status === "APPROVED") unique.set(item.id, item as Question);
        setQuestions([...unique.values()]);
      })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "QUESTION_POOL_FAILED"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [courseId]);

  const selectedQuestions = useMemo(() => questions.filter((question) => selected.includes(question.id)), [questions, selected]);
  const toggle = (id: string) => setSelected((current) => current.includes(id) ? current.filter((value) => value !== id) : current.length >= 1000 ? current : [...current, id]);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (Boolean(opensAt) !== Boolean(closesAt)) {
      setError("Set both opening and closing times, or leave both empty.");
      return;
    }
    if (opensAt && closesAt) {
      const openingTime = Date.parse(opensAt);
      const closingTime = Date.parse(closesAt);
      if (!Number.isFinite(openingTime) || !Number.isFinite(closingTime) || closingTime <= openingTime) {
        setError("The closing time must be later than the opening time.");
        return;
      }
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await adminApi.createExamination({
        courseOfferingId,
        title,
        questionCount: 200,
        durationSeconds: 7200,
        maxAttempts,
        selectionMode,
        questionOrderRandomized: randomizeQuestions,
        optionOrderRandomized: randomizeOptions,
        opensAt: opensAt ? new Date(opensAt).toISOString() : undefined,
        closesAt: closesAt ? new Date(closesAt).toISOString() : undefined,
        questionIds: selected
      });
      setExam({ id: result.id, status: "DRAFT" });
      setNotice("Examination draft created. Activate it after checking the schedule and question set.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "EXAM_CREATE_FAILED");
    } finally {
      setSaving(false);
    }
  };

  const activate = async () => {
    if (!exam) return;
    setSaving(true);
    setError("");
    try {
      const result = await adminApi.activateExamination(exam.id) as { status?: string };
      setExam({ ...exam, status: result.status ?? "ACTIVE" });
      setNotice("Examination activation completed.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "EXAM_ACTIVATION_FAILED");
    } finally {
      setSaving(false);
    }
  };

  const close = async () => {
    if (!exam) return;
    if (!window.confirm("Close this examination? It cannot be reopened from this workflow, and active attempts must have ended.")) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await adminApi.closeExamination(exam.id) as { status?: string };
      setExam({ ...exam, status: result.status ?? "CLOSED" });
      setNotice("Examination closed. Submitted attempts can now be graded and results reviewed.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "EXAM_CLOSE_FAILED");
    } finally {
      setSaving(false);
    }
  };

  return <section className="admin-exam-manager">
    <header><span>ELRAZI CONTROL CENTER</span><h2>Create examination</h2><p>{courseName ?? "Selected course offering"} · 200 MCQs · 120 minutes · configurable attempts</p></header>
    {notice && <div className="exam-manager-notice" role="status">{notice}</div>}
    {error && <div className="exam-manager-error" role="alert">{error}</div>}
    {exam ? <article className="exam-created-card"><span>EXAMINATION DRAFT</span><h3>{title}</h3><p>Reference: {exam.id}</p><strong>{exam.status}</strong>{exam.status === "DRAFT" && <button onClick={() => void activate()} disabled={saving}>{saving ? "Working…" : "Activate examination"}</button>}{["OPEN", "SCHEDULED"].includes(exam.status ?? "") && <button onClick={() => void close()} disabled={saving}>{saving ? "Working…" : "Close examination"}</button>}{exam.status === "CLOSED" && <p>Closed · proceed to Results Review to grade and publish.</p>}</article> : <form onSubmit={create}>
      <label>Examination title<input required minLength={3} maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Human Anatomy — Semester 1 Final" /></label>
      <div className="exam-manager-row"><label>Question selection<select value={selectionMode} onChange={(event) => setSelectionMode(event.target.value as "FIXED" | "RANDOM")}><option value="FIXED">Fixed question set</option><option value="RANDOM">Random draw from selected pool</option></select></label><label>Duration<input value="120 minutes" readOnly /></label></div>
      <div className="exam-manager-row"><label>Maximum attempts per student<select value={maxAttempts} onChange={(event) => setMaxAttempts(Number(event.target.value))}>{Array.from({ length: 10 }, (_, index) => index + 1).map((value) => <option key={value} value={value}>{value} {value === 1 ? "attempt" : "attempts"}</option>)}</select></label><div className="exam-manager-randomization"><span>Question and option order</span><label><input type="checkbox" checked={randomizeQuestions} onChange={(event) => setRandomizeQuestions(event.target.checked)} /> Randomize question order</label><label><input type="checkbox" checked={randomizeOptions} onChange={(event) => setRandomizeOptions(event.target.checked)} /> Randomize option order</label></div></div>
      <div className="exam-manager-row"><label>Opens at<input type="datetime-local" value={opensAt} onChange={(event) => setOpensAt(event.target.value)} /></label><label>Closes at<input type="datetime-local" value={closesAt} onChange={(event) => setClosesAt(event.target.value)} /></label></div>
      <div className="exam-question-pool"><div className="exam-pool-heading"><strong>Approved question pool</strong><span>{selected.length} selected · {questions.length} available · {selectionMode === "RANDOM" ? "randomly draw 200" : "use all 200"}</span></div>
        {loading ? <p>Loading approved questions…</p> : questions.length < 200 ? <p className="exam-pool-warning">At least 200 approved questions are required for this course. Current approved pool: {questions.length}.</p> : <div className="exam-pool-list">{questions.map((question) => <label key={question.id}><input type="checkbox" checked={selected.includes(question.id)} onChange={() => toggle(question.id)} disabled={!selected.includes(question.id) && selected.length >= (selectionMode === "FIXED" ? 200 : 1000)} /><span>{question.question_text}</span><small>{question.options.length} options</small></label>)}</div>}
      </div>
      <footer><span>{selectionMode === "RANDOM" ? `Selected pool: ${selectedQuestions.length} (at least 200 required; 200 will be drawn randomly).` : `Selected ${selectedQuestions.length} of exactly 200 questions.`} The server revalidates approval, course scope and question count.</span><button type="submit" disabled={saving || loading || (selectionMode === "FIXED" ? selected.length !== 200 : selected.length < 200) || questions.length < 200}>{saving ? "Creating…" : "Create draft"}</button></footer>
    </form>}
  </section>;
}
