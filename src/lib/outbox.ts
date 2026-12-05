export type PendingAnswer = {
  questionId: string;
  optionId: string;
  requestId: string;
};

export type EncryptedOutbox = {
  version: 1;
  iv: Uint8Array<ArrayBuffer>;
  ciphertext: ArrayBuffer;
};

const DATABASE = "elrazi-e-exam-private-vault";
const STORE = "vault";
const KEY_RECORD = "device-key";
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function assertScope(scope: string): void {
  if (!scope.trim() || scope.length > 256) {
    throw new TypeError("A valid student-and-attempt storage scope is required.");
  }
}

function validateAnswers(answers: PendingAnswer[]): void {
  if (!Array.isArray(answers) || answers.length > 200) {
    throw new TypeError("The answer queue must be an array of at most 200 answers.");
  }
  const requestIds = new Set<string>();
  for (const answer of answers) {
    if (
      !answer ||
      typeof answer.questionId !== "string" ||
      !answer.questionId ||
      typeof answer.optionId !== "string" ||
      !answer.optionId ||
      typeof answer.requestId !== "string" ||
      !answer.requestId ||
      requestIds.has(answer.requestId)
    ) {
      throw new TypeError("The pending answer queue contains an invalid or duplicate request.");
    }
    requestIds.add(answer.requestId);
  }
}

export async function encryptOutboxPayload(
  scope: string,
  answers: PendingAnswer[],
  key: CryptoKey,
): Promise<EncryptedOutbox> {
  assertScope(scope);
  validateAnswers(answers);
  const iv = new Uint8Array(new ArrayBuffer(12));
  crypto.getRandomValues(iv);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(scope), tagLength: 128 },
    key,
    encoder.encode(JSON.stringify(answers)),
  );
  return { version: 1, iv, ciphertext };
}

export async function decryptOutboxPayload(
  scope: string,
  encrypted: EncryptedOutbox,
  key: CryptoKey,
): Promise<PendingAnswer[]> {
  assertScope(scope);
  if (
    !encrypted ||
    encrypted.version !== 1 ||
    !(encrypted.iv instanceof Uint8Array) ||
    encrypted.iv.byteLength !== 12 ||
    !(encrypted.ciphertext instanceof ArrayBuffer)
  ) {
    throw new TypeError("The encrypted answer queue is invalid.");
  }
  const clear = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: encrypted.iv, additionalData: encoder.encode(scope), tagLength: 128 },
    key,
    encrypted.ciphertext,
  );
  const parsed: unknown = JSON.parse(decoder.decode(clear));
  if (!Array.isArray(parsed)) throw new TypeError("The decrypted answer queue is invalid.");
  validateAnswers(parsed as PendingAnswer[]);
  return parsed as PendingAnswer[];
}

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("Secure answer storage is unavailable in this browser."));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("Unable to open secure answer storage."));
    request.onblocked = () => reject(new Error("Secure answer storage is blocked by another tab."));
  });
}

async function readRecord<T>(database: IDBDatabase, id: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE, "readonly");
    const request = transaction.objectStore(STORE).get(id);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error ?? new Error("Unable to read secure storage."));
  });
}

async function writeRecord(database: IDBDatabase, id: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE, "readwrite");
    transaction.objectStore(STORE).put(value, id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Unable to save secure storage."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Secure storage transaction aborted."));
  });
}

async function deleteRecord(database: IDBDatabase, id: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE, "readwrite");
    transaction.objectStore(STORE).delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Unable to clear secure storage."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Secure storage transaction aborted."));
  });
}

async function getDeviceKey(database: IDBDatabase): Promise<CryptoKey> {
  const existing = await readRecord<CryptoKey>(database, KEY_RECORD);
  if (existing) return existing;

  const generated = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE, "readwrite");
    const store = transaction.objectStore(STORE);
    const request = store.get(KEY_RECORD);
    let selected: CryptoKey = generated;
    request.onsuccess = () => {
      if (request.result) selected = request.result as CryptoKey;
      else store.put(generated, KEY_RECORD);
    };
    transaction.oncomplete = () => resolve(selected);
    transaction.onerror = () => reject(transaction.error ?? new Error("Unable to create device key."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Device key transaction aborted."));
  });
}

/**
 * Persists unsynchronized answers as AES-256-GCM ciphertext.
 * The key is a non-extractable CryptoKey stored by IndexedDB; the user and attempt
 * scope is authenticated additional data, preventing ciphertext from being moved
 * between students or attempts.
 */
export async function saveOutbox(scope: string, answers: PendingAnswer[]): Promise<void> {
  assertScope(scope);
  validateAnswers(answers);
  const database = await openDatabase();
  try {
    const key = await getDeviceKey(database);
    const encrypted = await encryptOutboxPayload(scope, answers, key);
    await writeRecord(database, scope, encrypted);
  } finally {
    database.close();
  }
}

export async function readOutbox(scope: string): Promise<PendingAnswer[]> {
  assertScope(scope);
  const database = await openDatabase();
  try {
    const encrypted = await readRecord<EncryptedOutbox>(database, scope);
    if (!encrypted) return [];
    const key = await getDeviceKey(database);
    return await decryptOutboxPayload(scope, encrypted, key);
  } finally {
    database.close();
  }
}

export async function clearOutbox(scope: string): Promise<void> {
  assertScope(scope);
  const database = await openDatabase();
  try {
    await deleteRecord(database, scope);
  } finally {
    database.close();
  }
}

export function newAnswerRequestId(): string {
  return crypto.randomUUID();
}

export function remainingSeconds(deadline: string, serverAt: number, elapsedMs: number): number {
  const parsedDeadline = Date.parse(deadline);
  if (!Number.isFinite(parsedDeadline) || !Number.isFinite(serverAt) || !Number.isFinite(elapsedMs)) {
    return 0;
  }
  return Math.max(0, Math.ceil((parsedDeadline - serverAt - Math.max(0, elapsedMs)) / 1000));
}

export function clockText(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return [Math.floor(safe / 3600), Math.floor((safe % 3600) / 60), safe % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}
