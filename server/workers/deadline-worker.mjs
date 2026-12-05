/**
 * Server worker: auto-submit expired attempts and grade from their private snapshots.
 * Start only once in a dedicated worker process or one elected application instance.
 */
export function startDeadlineWorker({ attemptRepository, intervalMs = 5000, batchSize = 100, onError = () => {} }) {
  if (!attemptRepository ||
      typeof attemptRepository.autoSubmitExpiredAttempts !== "function" ||
      typeof attemptRepository.gradeSubmittedAttempt !== "function") {
    throw new TypeError("A complete attemptRepository is required.");
  }
  if (!Number.isInteger(intervalMs) || intervalMs < 1000) throw new RangeError("intervalMs must be at least 1000.");
  let running = false;
  let stopped = false;
  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try {
      const ids = await attemptRepository.autoSubmitExpiredAttempts({ batchSize });
      for (const attemptId of ids) {
        try { await attemptRepository.gradeSubmittedAttempt({ attemptId }); }
        catch (error) { onError(error, { attemptId, stage: "grading" }); }
      }
    } catch (error) {
      onError(error, { stage: "auto_submission" });
    } finally { running = false; }
  };
  const timer = setInterval(tick, intervalMs);
  return {
    runOnce: tick,
    stop() { stopped = true; clearInterval(timer); }
  };
}
