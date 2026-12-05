import test from "node:test";
import assert from "node:assert/strict";
import { startDeadlineWorker } from "./deadline-worker.mjs";

test("deadline worker grades every auto-submitted attempt", async () => {
  const graded = [];
  const worker = startDeadlineWorker({
    intervalMs: 1000,
    attemptRepository: {
      autoSubmitExpiredAttempts: async () => ["a1", "a2"],
      gradeSubmittedAttempt: async ({ attemptId }) => { graded.push(attemptId); }
    }
  });
  worker.stop();
  await worker.runOnce();
  assert.deepEqual(graded, ["a1", "a2"]);
});

test("deadline worker reports grading failures and continues batch", async () => {
  const errors = [], graded = [];
  const worker = startDeadlineWorker({
    intervalMs: 1000, onError: (error, context) => errors.push(context),
    attemptRepository: {
      autoSubmitExpiredAttempts: async () => ["bad", "good"],
      gradeSubmittedAttempt: async ({ attemptId }) => {
        if (attemptId === "bad") throw new Error("temporary failure");
        graded.push(attemptId);
      }
    }
  });
  worker.stop();
  await worker.runOnce();
  assert.deepEqual(graded, ["good"]);
  assert.equal(errors[0].attemptId, "bad");
});
