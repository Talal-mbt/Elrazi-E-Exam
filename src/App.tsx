import { useEffect, useMemo, useState } from "react";
import { countAnswered, formatTime } from "./lib/exam";

type Option = { id: string; label: string };
type Question = { id: number; stem: string; options: Option[] };

const TOTAL = 200;
const ANSWER_KEY = "elrazi-e-exam-preview-v1";
const sample: Question = {
  id: 32,
  stem: "A 28-year-old woman, G1P0, at 32 weeks of gestation, presents with painless vaginal bleeding. Ultrasound shows a low-lying placenta. What is the most appropriate management?",
  options: [
    { id: "A", label: "Immediate delivery" },
    { id: "B", label: "Bed rest and avoid vaginal examination" },
    { id: "C", label: "Start corticosteroids" },
    { id: "D", label: "Cesarean section" },
    { id: "E", label: "Induction of labor" }
  ]
};
const optionIds = ["A", "B", "C", "D", "E"];

function blankQuestion(id: number): Question {
  return {
    id,
    stem: "This is a demonstration slot. Approved question text and options will be delivered securely from the university question bank.",
    options: optionIds.map((letter) => ({ id: letter, label: "Demonstration option " + letter }))
  };
}

function readDemoAnswers(): Record<number, string> {
  try {
    const raw = localStorage.getItem(ANSWER_KEY);
    return raw ? JSON.parse(raw) as Record<number, string> : {};
  } catch {
    return {};
  }
}

function Mark({ children }: { children: string }) {
  return <span aria-hidden="true" className="mark">{children}</span>;
}

export default function App() {
  const [surface, setSurface] = useState<"student" | "admin">("student");
  const [number, setNumber] = useState(32);
  const [answers, setAnswers] = useState<Record<number, string>>(readDemoAnswers);
  const [flagged, setFlagged] = useState<number[]>([]);
  const [remaining, setRemaining] = useState(7164);
  const [search, setSearch] = useState("");
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [reviewed, setReviewed] = useState(false);

  useEffect(() => {
    if (submitted) return;
    const timer = window.setInterval(() => setRemaining((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [submitted]);

  useEffect(() => {
    try {
      localStorage.setItem(ANSWER_KEY, JSON.stringify(answers));
    } catch {
      // Browser storage is used only for this non-official preview.
    }
  }, [answers]);

  useEffect(() => {
    if (remaining === 0) setSubmitted(true);
  }, [remaining]);

  const question = number === sample.id ? sample : blankQuestion(number);
  const answered = countAnswered(answers);
  const completed = useMemo(
    () => new Set(Object.keys(answers).filter((key) => Boolean(answers[Number(key)])).map(Number)),
    [answers]
  );

  function moveTo(next: number) {
    setNumber(Math.max(1, Math.min(TOTAL, next)));
    setNavigatorOpen(false);
  }

  function resetPreview() {
    setAnswers({});
    setFlagged([]);
    setNumber(32);
    setRemaining(7164);
    setSubmitted(false);
    setReviewed(false);
    setNavigatorOpen(false);
    localStorage.removeItem(ANSWER_KEY);
  }

  if (surface === "admin") {
    return <ControlCenter onBack={() => setSurface("student")} reviewed={reviewed} onReview={() => setReviewed(true)} />;
  }

  return (
    <main className="app-shell">
      <div className="preview-banner"><span>PREVIEW MODE</span> Demonstration only · No official student records or exam results</div>
      <header className="exam-hero">
        <div className="university-lockup">
          <img src="/assets/elrazi-logo.webp" className="university-logo" alt="Elrazi University crest" />
          <div className="university-title">
            <div className="arabic-title" lang="ar">جامعة الرازي</div>
            <div className="english-title">Elrazi University</div>
            <div className="red-rule" />
            <div className="subject-chip">Subject: <strong>Obs and Gyne</strong></div>
          </div>
        </div>
        <section className="candidate-card" aria-label="Student and time information">
          <div className="candidate-avatar">DS</div>
          <div className="candidate-info">
            <div><span>User ID:</span> <strong>EX-0001</strong></div>
            <div><span>Name:</span> <strong>Demo Student</strong></div>
            <div className="clock-line"><Mark>◷</Mark><strong className={remaining < 600 ? "countdown urgent" : "countdown"}>{formatTime(remaining)}</strong></div>
            <small>Time remaining · 2 hours</small>
          </div>
        </section>
        <button className="admin-shortcut" onClick={() => setSurface("admin")}>Control Center ↗</button>
      </header>

      <nav className="exam-toolbar" aria-label="Exam navigation">
        <button className="question-progress" onClick={() => setNavigatorOpen((value) => !value)}>
          <span className="list-symbol">☷</span>
          <span>Question <b>{number}</b> of <strong>{TOTAL}</strong></span>
        </button>
        <form className="question-search" onSubmit={(event) => {
          event.preventDefault();
          const match = search.match(/\d+/);
          if (match) moveTo(Number(match[0]));
        }}>
          <Mark>⌕</Mark>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by question number..." aria-label="Search by question number" />
        </form>
        <div className="subject-label">Subject: <strong>Obs and Gyne</strong><span>♀</span></div>
      </nav>

      {navigatorOpen && (
        <section className="navigator-panel">
          <div className="navigator-heading">
            <strong>Question navigator</strong>
            <small>{answered} answered · {flagged.length} flagged</small>
            <button onClick={() => setNavigatorOpen(false)} aria-label="Close question navigator">×</button>
          </div>
          <div className="navigator-grid">
            {Array.from({ length: TOTAL }, (_, index) => index + 1).map((item) => (
              <button key={item} onClick={() => moveTo(item)} className={[
                "navigator-number", number === item ? "current" : "",
                completed.has(item) ? "answered" : "",
                flagged.includes(item) ? "flagged" : ""
              ].join(" ")}>{item}</button>
            ))}
          </div>
          <div className="navigator-legend"><i className="answered-dot" /> Answered <i className="current-dot" /> Current <i className="flagged-dot" /> Flagged</div>
        </section>
      )}

      <section className="question-card">
        <div className="watermark" aria-hidden="true"><img src="/assets/elrazi-logo.webp" alt="" /></div>
        <div className="question-inner">
          <div className="question-title-row">
            <span className="question-tag">Question:</span>
            <button className={flagged.includes(number) ? "flag-control active" : "flag-control"}
              disabled={submitted}
              onClick={() => setFlagged((values) => values.includes(number) ? values.filter((v) => v !== number) : [...values, number])}>
              ⚑ {flagged.includes(number) ? "Marked for review" : "Mark for review"}
            </button>
          </div>
          <h1>{question.stem}</h1>
          {number !== sample.id && <p className="placeholder-note">Demo placeholder: live questions are provided by the approved university question bank after authentication.</p>}
          <div className="option-list">
            {question.options.map((option) => (
              <label key={option.id} className={["answer-option", answers[number] === option.id ? "selected" : "", submitted ? "locked" : ""].join(" ")}>
                <input type="radio" name={"question-" + number} value={option.id}
                  checked={answers[number] === option.id} disabled={submitted}
                  onChange={() => setAnswers((values) => ({ ...values, [number]: option.id }))} />
                <span className="radio-ui" />
                <span className="option-code">{option.id}.</span>
                <span>{option.label}</span>
              </label>
            ))}
          </div>
        </div>
      </section>

      <footer className="exam-controls">
        <button className="previous-button" disabled={number === 1 || submitted} onClick={() => moveTo(number - 1)}>
          <span>←</span> Previous Question
        </button>
        <button className="position-button" onClick={() => setNavigatorOpen((value) => !value)}>
          <span>▤</span> {number} / {TOTAL}
        </button>
        {submitted ? (
          <button className="next-button" onClick={resetPreview}>Restart preview <span>↻</span></button>
        ) : number === TOTAL ? (
          <button className="next-button" onClick={() => setSubmitOpen(true)}>Review & Submit <span>➜</span></button>
        ) : (
          <button className="next-button" onClick={() => moveTo(number + 1)}>Next Question <span>➜</span></button>
        )}
      </footer>

      <div className="exam-footnote">
        <span><i /> {answered} of {TOTAL} demonstration answers selected</span>
        <button disabled={submitted} onClick={() => setSubmitOpen(true)}>Finish exam</button>
      </div>

      {submitOpen && (
        <div className="overlay" onClick={() => setSubmitOpen(false)}>
          <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-submit" onClick={(event) => event.stopPropagation()}>
            <button className="dialog-close" onClick={() => setSubmitOpen(false)} aria-label="Close">×</button>
            <span className="dialog-eyebrow">FINAL REVIEW</span>
            <h2 id="confirm-submit">Submit this examination?</h2>
            <p>In a live exam, final submission locks the attempt and sends it to the university grading service.</p>
            <div className="review-summary">
              <div><strong>{answered}</strong><small>Answered</small></div>
              <div><strong>{TOTAL - answered}</strong><small>Unanswered</small></div>
              <div><strong>{flagged.length}</strong><small>Flagged</small></div>
            </div>
            <button className="confirm-button" onClick={() => { setSubmitted(true); setSubmitOpen(false); }}>Confirm demo submission</button>
            <button className="text-button" onClick={() => { setSubmitOpen(false); setNavigatorOpen(true); }}>Return to questions</button>
          </section>
        </div>
      )}

      {submitted && (
        <div className="overlay">
          <section className="dialog submitted-dialog" role="dialog" aria-modal="true">
            <div className="success-mark">✓</div>
            <span className="dialog-eyebrow">PREVIEW SUBMITTED</span>
            <h2>Demonstration attempt submitted</h2>
            <p>This preview does not calculate or publish official results. In production, grading takes place on the server and results remain hidden until authorized approval and publication.</p>
            <button className="confirm-button" onClick={() => setSurface("admin")}>View Control Center preview</button>
            <button className="text-button" onClick={resetPreview}>Restart preview</button>
          </section>
        </div>
      )}
    </main>
  );
}

function ControlCenter({ onBack, reviewed, onReview }: { onBack: () => void; reviewed: boolean; onReview: () => void }) {
  const [active, setActive] = useState("Overview");
  const menu = ["Overview", "Examinations", "Question Bank", "Students", "Result Approvals", "Audit Log"];
  return (
    <main className="control-app">
      <div className="preview-banner"><span>ADMIN PREVIEW</span> Static demonstration · No real admin authentication is configured</div>
      <header className="control-header">
        <div className="control-brand"><img src="/assets/elrazi-logo.webp" alt="" /><div><strong>ELRAZI CONTROL CENTER</strong><small>Examination Management</small></div></div>
        <button onClick={onBack}>← Student exam view</button>
      </header>
      <div className="control-layout">
        <aside className="control-sidebar">
          <div className="admin-profile"><span>SA</span><div><strong>System Administrator</strong><small>Demo role · Preview only</small></div></div>
          {menu.map((item, index) => <button key={item} className={active === item ? "active" : ""} onClick={() => setActive(item)}><span>{["▦", "▣", "☷", "♙", "✓", "≡"][index]}</span>{item}</button>)}
          <small className="sidebar-bottom">ELRAZI UNIVERSITY<br />E-EXAM PLATFORM</small>
        </aside>
        <section className="control-main">
          <div className="control-title"><div><span>UNIVERSITY OPERATIONS</span><h1>{active}</h1><p>Monitor and manage the university examination service.</p></div><b>◈ Secure workspace preview</b></div>
          <div className="metric-grid">
            <Metric title="Registered students" value="—" note="Connect university records" />
            <Metric title="Active examinations" value="—" note="Live service not connected" />
            <Metric title="Approved questions" value="—" note="Awaiting question bank" />
            <Metric title="Pending results" value={reviewed ? "Reviewed" : "—"} note="Preview-only approval item" />
          </div>
          <div className="admin-panels">
            <section className="admin-panel">
              <div className="panel-heading"><div><h2>Result approval workflow</h2><p>Students only see results after approval and publication.</p></div><span>{reviewed ? "Reviewed in preview" : "Demo item"}</span></div>
              <div className="approval-row"><div className="tiny-avatar">DS</div><div className="candidate-name"><strong>Demo Student · EX-0001</strong><small>Obs and Gyne · Fifth Year</small></div><button onClick={onReview} disabled={reviewed}>{reviewed ? "Reviewed ✓" : "Review item"}</button></div>
              <p className="demo-disclaimer">Fictional data for interface preview only. No student record or score exists behind this item.</p>
            </section>
            <section className="admin-panel readiness-panel">
              <div className="panel-heading"><div><h2>Readiness checklist</h2><p>Before real university use</p></div></div>
              <ul>
                <li><i className="complete">✓</i> University visual identity</li>
                <li><i className="complete">✓</i> Exam screen prototype</li>
                <li><i className="pending">!</i> Connect production database</li>
                <li><i className="pending">!</i> Admin authentication and MFA</li>
                <li><i className="pending">!</i> Security and load testing</li>
              </ul>
            </section>
          </div>
        </section>
      </div>
    </main>
  );
}

function Metric({ title, value, note }: { title: string; value: string; note: string }) {
  return <div className="metric"><span>{title}</span><strong>{value}</strong><small>{note}</small></div>;
}
