import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, clearApiAccessToken, setApiAccessToken, studentApi } from "./api";

describe("typed API client", () => {
  afterEach(() => { vi.unstubAllGlobals(); clearApiAccessToken(); });
  it("uses no-store, same-origin credentials and an in-memory bearer token", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    setApiAccessToken("short-lived-token");
    await studentApi.examinations();
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/v1/me/examinations");
    expect(init.credentials).toBe("same-origin");
    expect(init.cache).toBe("no-store");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer short-lived-token");
  });
  it("surfaces structured API errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "FORBIDDEN" }), { status: 403 })));
    await expect(studentApi.academicProfile()).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" } satisfies Partial<ApiError>);
  });
  it("does not expose a student results client and rejects malformed success envelopes", async () => {
    expect("publishedResults" in studentApi).toBe(false);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ result: [] }), { status: 200 })));
    await expect(studentApi.academicProfile()).rejects.toMatchObject({ code: "INVALID_API_RESPONSE" });
  });

  it("starts or resumes an attempt and saves answers with an idempotency key", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: {
        id: "attempt-1", attempt_number: 1, started_at: "2026-12-05T10:00:00Z",
        deadline_at: "2026-12-05T12:00:00Z", status: "IN_PROGRESS",
        examinationId: "exam-1", title: "Test", resumed: true, questions: []
      } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: {
        attempt_id: "attempt-1", question_id: "question-1",
        selected_option_key: "B", is_flagged: false, saved_at: "2026-12-05T10:05:00Z"
      } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const attempt = await studentApi.startOrResumeAttempt("exam-1");
    expect(attempt.resumed).toBe(true);
    await studentApi.saveAttemptAnswer("attempt-1", "question-1", {
      selectedOptionKey: "B", flagged: false
    }, "event-key-123456789");
    const [startUrl, startInit] = fetchMock.mock.calls[0];
    expect(startUrl).toBe("/v1/examinations/exam-1/attempts");
    expect(startInit.method).toBe("POST");
    const [answerUrl, answerInit] = fetchMock.mock.calls[1];
    expect(answerUrl).toBe("/v1/attempts/attempt-1/answers/question-1");
    expect(answerInit.method).toBe("PUT");
    expect(new Headers(answerInit.headers).get("Idempotency-Key")).toBe("event-key-123456789");
  });

});