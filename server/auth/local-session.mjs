import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function digest(value) {
  return createHash("sha256").update(value, "utf8").digest();
}

function equalDigest(expected, actual) {
  if (!Buffer.isBuffer(expected) || !Buffer.isBuffer(actual) || expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

/**
 * Generate opaque browser credentials. Only the returned digests belong in the database;
 * raw session tokens must be sent only in Secure/HttpOnly cookies and never logged.
 */
export function createSessionCredentials({ random = randomBytes } = {}) {
  const sessionToken = random(TOKEN_BYTES).toString("base64url");
  const csrfToken = random(TOKEN_BYTES).toString("base64url");
  return Object.freeze({
    sessionToken,
    csrfToken,
    tokenHash: digest(sessionToken),
    csrfTokenHash: digest(csrfToken)
  });
}

export function hashSessionToken(token) {
  if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) return null;
  return digest(token);
}

export function verifySessionToken(token, storedHash) {
  const candidate = hashSessionToken(token);
  return candidate !== null && equalDigest(storedHash, candidate);
}

export function verifyCsrfToken(token, storedHash) {
  const candidate = hashSessionToken(token);
  return candidate !== null && equalDigest(storedHash, candidate);
}

/** Parse a Cookie header without decoding or accepting duplicate security-cookie names. */
export function readCookie(header, name) {
  if (typeof header !== "string" || typeof name !== "string" || !name) return null;
  const matches = [];
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 1) continue;
    if (part.slice(0, separator).trim() === name) matches.push(part.slice(separator + 1).trim());
  }
  return matches.length === 1 ? matches[0] : null;
}

function cookieName(production) {
  return production ? "__Host-elrazi_session" : "elrazi_session";
}

export function buildSessionCookie(token, { production = process.env.NODE_ENV === "production", maxAgeSeconds } = {}) {
  if (!hashSessionToken(token)) throw new TypeError("A valid opaque session token is required.");
  if (!Number.isInteger(maxAgeSeconds) || maxAgeSeconds < 0) throw new TypeError("maxAgeSeconds must be a non-negative integer.");
  return `${cookieName(production)}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${production ? "; Secure" : ""}`;
}

export function buildCsrfCookie(token, { production = process.env.NODE_ENV === "production", maxAgeSeconds } = {}) {
  if (!hashSessionToken(token)) throw new TypeError("A valid CSRF token is required.");
  if (!Number.isInteger(maxAgeSeconds) || maxAgeSeconds < 0) throw new TypeError("maxAgeSeconds must be a non-negative integer.");
  return `elrazi_csrf=${token}; Path=/; SameSite=Lax; Max-Age=${maxAgeSeconds}${production ? "; Secure" : ""}`;
}

export function buildExpiredSessionCookies({ production = process.env.NODE_ENV === "production" } = {}) {
  const secure = production ? "; Secure" : "";
  return [
    `${cookieName(production)}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
    `elrazi_csrf=; Path=/; SameSite=Lax; Max-Age=0${secure}`
  ];
}

/** Compare the readable CSRF cookie and request header, then verify the DB digest. */
export function verifyCsrfRequest({ cookieToken, headerToken, storedHash }) {
  if (typeof cookieToken !== "string" || typeof headerToken !== "string") return false;
  const left = Buffer.from(cookieToken, "utf8");
  const right = Buffer.from(headerToken, "utf8");
  if (left.length !== right.length || !timingSafeEqual(left, right)) return false;
  return verifyCsrfToken(cookieToken, storedHash);
}
