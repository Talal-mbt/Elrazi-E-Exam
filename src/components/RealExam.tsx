import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { studentApi, type StartedAttempt } from "../lib/api";
import "./RealExam.css";

type AnswerState = {
  selectedOptionKey: string | null;
  flagged: boolean;
  sync: "saved" | "saving" | "failed";
};

type PendingSave = {
  selectedOptionKey: string | null;
  flagged: boolean;
  idempotencyKey: string;
  sequence: number;
};

type Props = {
  examinationId: string;
  onExit: () => void;
};

const formatTime = (milliseconds: number) => {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return [hours, minutes, remainder].map((value) => String(value).padStart(2, "0")).join(":");
};

/**
 * Server-backed exam surface. Mount only after the university OIDC login flow
 * has set the in-memory API access token. The server owns the deadline, answer
 * validation, saved state, submission lock and grading.
 */
export default function RealExam({ examinationId, onExit }: Props) {
  const [attempt, setAttempt] = useState<StartedAttempt | null>(null);
  const [answers, setAnswers] = useState<Record<string, AnswerState>>({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [receipt, setReceipt] = useState<{ attemptId: string; status: string; submittedAt: string } | null>(null);
  const [error, setError] = useState("");
  const [clock, setClock] = useState(Date.now());
  const [pendingCount, setPendingCount] = useState(0);
  const pendingRef = useRef(new Map<string, PendingSave>());
  const inFlightRef = useRef(new Map<string, Promise<void>>());
  const sequenceRef = useRef(new Map<string, number>());
  const serverOffsetRef = useRef(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    studentApi.startOrResumeAttempt(examinationId).then((started) => {
      if (!active) return;
      setAttempt(started);
      serverOffsetRef.current = Date.parse(started.server_now) - Date.now();
      const restored: Record<string, AnswerState> = {};
      for (const saved of started.savedAnswers ?? []) {
        restored[saved.question_id] = {
          selectedOptionKey: saved.selected_option_key,
          flagged: saved.is_flagged,
          sync: "saved"
        };
      }
      setAnswers(restored);
      setCurrentIndex(0);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "EXAM_START_FAILED");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [examinationId]);

  useEffect(() => {
    const interval = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  const remainingMs = useMemo(() => {
    if (!attempt) return 0;
    return Math.max(0, Date.parse(attempt.deadline_at) - (clock + serverOffsetRef.current));
  }, [attempt, clock]);
  const expired = Boolean(attempt && remainingMs <= 0);
  const questions = attempt?.questions ?? [];
  const currentQuestion = questions[currentIndex];
  const answeredCount = questions.filter((question) => Boolean(answers[question.id]?.selectedOptionKey)).length;
  const flaggedCount = questions.filter((question) => answers[question.id]?.flagged).length;

  const sendSave = useCallback(async (questionId: string, payload: PendingSave, attemptId: string) => {
    const existing = inFlightRef.current.get(questionId);
    if (existing) await existing.catch(() => undefined);
    const latest = pendingRef.current.get(questionId);
    if (!latest || latest.sequence !== payload.sequence) return;
    const task = (async () => {
      let lastError: unknown;
      for (let retry = 0; retry < 3; retry += 1) {
        try {
          await studentApi.saveAttemptAnswer(
            attemptId,
            questionId,
            { selectedOptionKey: payload.selectedOptionKey, flagged: payload.flagged },
            payload.idempotencyKey
          );
          const activePending = pendingRef.current.get(questionId);
          if (activePending?.sequence === payload.sequence) {
            pendingRef.current.delete(questionId);
            setAnswers((current) => ({
              ...current,
              [questionId]: { selectedOptionKey: payload.selectedOptionKey, flagged: payload.flagged, sync: "saved" }
            }));
          }
          return;
        } catch (cause) {
          lastError = cause;
          if (retry < 2) await new Promise((resolve) => window.setTimeout(resolve, 400 * (2 ** retry)));
        }
      }
      const activePending = pendingRef.current.get(questionId);
      if (activePending?.sequence === payload.sequence) {
        setAnswers((current) => ({
          ...current,
          [questionId]: { selectedOptionKey: payload.selectedOptionKey, flagged: payload.flagged, sync: "failed" }
        }));
        throw lastError;
      }
    })();
    inFlightRef.current.set(questionId, task);
    setPendingCount(pendingRef.current.size);
    try {
      await task;
    } finally {
      if (inFlightRef.current.get(questionId) === task) inFlightRef.current.delete(questionId);
      setPendingCount(pendingRef.current.size);
    }
  }, []);

  const persist = useCallback((questionId: string, selectedOptionKey: string | null, flagged: boolean) => {
    if (!attempt || receipt || expired) return;
    const sequence = (sequenceRef.current.get(questionId) ?? 0) + 1;
    sequenceRef.current.set(questionId, sequence);
    const payload: PendingSave = {
      selectedOptionKey,
      flagged,
      idempotencyKey: window.crypto.randomUUID(),
      sequence
    };
    pendingRef.current.set(questionId, payload);
    setAnswers((current) => ({
      ...current,
      [questionId]: { selectedOptionKey, flagged, sync: "saving" }
    }));
    setPendingCount(pendingRef.current.size);
    void sendSave(questionId, payload, attempt.id).catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : "ANSWER_SAVE_FAILED");
    });
  }, [attempt, expired, receipt, sendSave]);

  const retryFailed = useCallback(() => {
    if (!attempt) return;
    for (const [questionId, payload] of pendingRef.current.entries()) {
      void sendSave(questionId, payload, attempt.id).catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : "ANSWER_SAVE_FAILED");
      });
    }
  }, [attempt, sendSave]);

  const submit = useCallback(async () => {
    if (!attempt || expired || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const pending = [...inFlightRef.current.values()];
      await Promise.all(pending);
      if (pendingRef.current.size > 0) {
        throw new Error("WAIT_FOR_ANSWERS_TO_SYNC");
      }
      const result = await studentApi.submitAttempt(attempt.id);
      setReceipt(result);
      setConfirmSubmit(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "SUBMISSION_FAILED");
    } finally {
      setSubmitting(false);
    }
  }, [attempt, expired, submitting]);

  if (loading) return <main className="real-exam-shell"><div className="real-exam-loading">Preparing your examination securely…</div></main>;
  if (error && !attempt) return <main className="real-exam-shell"><section className="real-exam-error"><h1>Unable to start examination</h1><p>{error}</p><button onClick={onExit}>Return</button></section></main>;
  if (!attempt) return null;

  if (receipt) {
    return <main className="real-exam-shell"><section className="real-exam-receipt">
      <div className="receipt-check">✓</div>
      <span className="real-exam-kicker">SUBMISSION RECEIVED</span>
      <h1>Your examination has been submitted</h1>
      <p>Your submission receipt has been recorded. Results and grades are not available in the student portal.</p>
      <dl><div><dt>Receipt ID</dt><dd>{receipt.attemptId}</dd></div><div><dt>Status</dt><dd>{receipt.status}</dd></div><div><dt>Submitted at</dt><dd>{new Date(receipt.submittedAt).toLocaleString()}</dd></div></dl>
      <button className="real-exam-primary" onClick={onExit}>Return to student portal</button>
    </section></main>;
  }

  if (!currentQuestion) return <main className="real-exam-shell"><section className="real-exam-error"><h1>Examination unavailable</h1><p>The server returned an empty question set. Your attempt has not been submitted.</p><button onClick={onExit}>Return</button></section></main>;

  return <main className="real-exam-shell">
    <header className="real-exam-header">
      <div className="real-exam-university-lockup">
        <img src="/assets/elrazi-logo.webp" alt="Elrazi University" />
        <div><span className="real-exam-kicker">جامعة الرازي · ELRAZI UNIVERSITY</span><h1>{attempt.title}</h1><p>SECURE EXAMINATION · Attempt {attempt.attempt_number} · {questions.length} questions</p></div>
      </div>
      <div className="real-exam-candidate-card">
        <div className="real-exam-candidate-mark">✓</div>
        <div className="real-exam-candidate-meta"><b>Verified university session</b><span>Attempt reference</span><strong>{attempt.id.slice(0, 12).toUpperCase()}</strong></div>
        <div className={expired ? "real-exam-timer expired" : "real-exam-timer"}><span>TIME REMAINING</span><strong>{formatTime(remainingMs)}</strong></div>
      </div>
    </header>
    <div className="real-exam-statusbar">
      <span>{answeredCount} / {questions.length} answered</span>
      <span>{flaggedCount} flagged for review</span>
      <span>{pendingCount > 0 ? `${pendingCount} syncing` : "All changes synchronized"}</span>
    </div>
    {error && <div className="real-exam-alert" role="alert"><span>{error}</span><button onClick={retryFailed}>Retry pending saves</button></div>}
    {expired && <div className="real-exam-alert expired" role="status">The server deadline has passed. Your attempt is locked and the server will finalize it automatically.</div>}
    <div className="real-exam-layout">
      <section className="real-exam-question">
        <div className="real-exam-question-heading"><span>QUESTION {currentIndex + 1} OF {questions.length}</span><button className={answers[currentQuestion.id]?.flagged ? "flag-button active" : "flag-button"} onClick={() => persist(currentQuestion.id, answers[currentQuestion.id]?.selectedOptionKey ?? null, !answers[currentQuestion.id]?.flagged)} disabled={expired}>⚑ {answers[currentQuestion.id]?.flagged ? "Flagged" : "Mark for review"}</button></div>
        <h2>{currentQuestion.stem}</h2>
        <div className="real-exam-options">
          {currentQuestion.options.map((option) => {
            const selected = answers[currentQuestion.id]?.selectedOptionKey === option.key;
            return <button key={option.key} className={selected ? "real-exam-option selected" : "real-exam-option"} onClick={() => persist(currentQuestion.id, option.key, answers[currentQuestion.id]?.flagged ?? false)} disabled={expired}>
              <span className="option-key">{option.key}</span><span>{option.text}</span>{selected && <span className="option-selected">Selected</span>}
            </button>;
          })}
        </div>
        <div className="real-exam-navigation">
          <button className="real-exam-secondary" onClick={() => setCurrentIndex((index) => Math.max(0, index - 1))} disabled={currentIndex === 0}>Previous</button>
          <button className="real-exam-primary" onClick={() => setCurrentIndex((index) => Math.min(questions.length - 1, index + 1))} disabled={currentIndex === questions.length - 1}>Next question</button>
        </div>
      </section>
      <aside className="real-exam-sidebar">
        <h2>Question navigator</h2>
        <div className="real-exam-grid">
          {questions.map((question, index) => {
            const state = answers[question.id];
            const classes = ["question-nav-item", index === currentIndex ? "current" : "", state?.selectedOptionKey ? "answered" : "", state?.flagged ? "flagged" : ""].filter(Boolean).join(" ");
            return <button key={question.id} className={classes} onClick={() => setCurrentIndex(index)}>{index + 1}</button>;
          })}
        </div>
        <div className="real-exam-legend"><span><i className="answered" /> Answered</span><span><i className="flagged" /> Flagged</span><span><i className="current" /> Current</span></div>
        <div className="real-exam-submit-card"><strong>Ready to submit?</strong><p>Check unanswered and flagged questions before final submission.</p><button className="real-exam-submit" onClick={() => setConfirmSubmit(true)} disabled={expired || submitting}>Finish examination</button></div>
      </aside>
    </div>
    {confirmSubmit && <div className="real-exam-modal-backdrop" role="presentation"><section className="real-exam-modal" role="dialog" aria-modal="true" aria-labelledby="submit-title">
      <h2 id="submit-title">Confirm final submission</h2><p>You have answered {answeredCount} of {questions.length} questions and flagged {flaggedCount}. Once submitted, you cannot return to the examination.</p>
      <div className="real-exam-modal-actions"><button className="real-exam-secondary" onClick={() => setConfirmSubmit(false)} disabled={submitting}>Continue exam</button><button className="real-exam-primary" onClick={() => void submit()} disabled={submitting || pendingCount > 0}>{submitting ? "Submitting…" : "Confirm submission"}</button></div>
    </section></div>}
  </main>;
}
