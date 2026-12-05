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
  it("rejects malformed success envelopes", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ result: [] }), { status: 200 })));
    await expect(studentApi.publishedResults()).rejects.toMatchObject({ code: "INVALID_API_RESPONSE" });
  });
});
