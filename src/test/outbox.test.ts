import { describe, expect, it } from "vitest";
import {
  clockText,
  decryptOutboxPayload,
  encryptOutboxPayload,
  newAnswerRequestId,
  remainingSeconds,
  type PendingAnswer
} from "../lib/outbox";

const sample: PendingAnswer[] = [
  { questionId: "q-1", optionId: "B", requestId: "request-1" },
  { questionId: "q-2", optionId: "D", requestId: "request-2" }
];

async function makeKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

describe("encrypted answer outbox", () => {
  it("round-trips pending answers without exposing their text in ciphertext", async () => {
    const key = await makeKey();
    const encrypted = await encryptOutboxPayload("student-1:attempt-1", sample, key);
    const cipherText = new TextDecoder().decode(encrypted.ciphertext);
    expect(cipherText).not.toContain("questionId");
    expect(cipherText).not.toContain("request-1");
    await expect(decryptOutboxPayload("student-1:attempt-1", encrypted, key)).resolves.toEqual(sample);
  });

  it("binds encrypted answers to one student and attempt scope", async () => {
    const key = await makeKey();
    const encrypted = await encryptOutboxPayload("student-1:attempt-1", sample, key);
    await expect(decryptOutboxPayload("student-2:attempt-1", encrypted, key)).rejects.toBeDefined();
    await expect(decryptOutboxPayload("student-1:attempt-2", encrypted, key)).rejects.toBeDefined();
  });

  it("rejects duplicate request IDs and invalid answer queue sizes", async () => {
    const key = await makeKey();
    await expect(encryptOutboxPayload("student-1:attempt-1", [
      sample[0]!,
      { ...sample[1]!, requestId: sample[0]!.requestId }
    ], key)).rejects.toThrow("invalid or duplicate");
    await expect(encryptOutboxPayload("", sample, key)).rejects.toThrow("scope");
  });

  it("uses the server deadline and monotonic elapsed time for the visible clock", () => {
    const deadline = "2026-12-05T14:00:00.000Z";
    const serverAt = Date.parse("2026-12-05T12:00:00.000Z");
    expect(remainingSeconds(deadline, serverAt, 36_000)).toBe(7_164);
    expect(remainingSeconds(deadline, serverAt, 7_200_000)).toBe(0);
    expect(remainingSeconds("not-a-date", serverAt, 0)).toBe(0);
    expect(clockText(7_164)).toBe("01:59:24");
    expect(clockText(-1)).toBe("00:00:00");
  });

  it("creates distinct idempotency request IDs", () => {
    expect(newAnswerRequestId()).not.toBe(newAnswerRequestId());
  });
});
