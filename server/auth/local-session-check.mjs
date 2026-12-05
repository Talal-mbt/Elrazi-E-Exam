import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCsrfCookie,
  buildExpiredSessionCookies,
  buildSessionCookie,
  createSessionCredentials,
  hashSessionToken,
  readCookie,
  verifyCsrfRequest,
  verifyCsrfToken,
  verifySessionToken
} from "./local-session.mjs";

test("creates independent opaque credentials and stores only SHA-256 digests", () => {
  const credentials = createSessionCredentials();
  assert.match(credentials.sessionToken, /^[A-Za-z0-9_-]{43}$/);
  assert.match(credentials.csrfToken, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(credentials.sessionToken, credentials.csrfToken);
  assert.equal(credentials.tokenHash.length, 32);
  assert.equal(credentials.csrfTokenHash.length, 32);
  assert.equal(verifySessionToken(credentials.sessionToken, credentials.tokenHash), true);
  assert.equal(verifyCsrfToken(credentials.csrfToken, credentials.csrfTokenHash), true);
  assert.equal(verifySessionToken(credentials.csrfToken, credentials.tokenHash), false);
});

test("rejects malformed tokens and incorrect stored digests", () => {
  assert.equal(hashSessionToken("short"), null);
  assert.equal(verifySessionToken("short", Buffer.alloc(32)), false);
  assert.equal(verifySessionToken("A".repeat(43), Buffer.alloc(32)), false);
});

test("session cookie is HttpOnly, host-only, SameSite=Lax and Secure in production", () => {
  const { sessionToken } = createSessionCredentials();
  const cookie = buildSessionCookie(sessionToken, { production: true, maxAgeSeconds: 1800 });
  assert.match(cookie, /^__Host-elrazi_session=/);
  assert.match(cookie, /; Path=\//);
  assert.match(cookie, /; HttpOnly/);
  assert.match(cookie, /; SameSite=Lax/);
  assert.match(cookie, /; Secure/);
  assert.match(cookie, /; Max-Age=1800/);
  assert.doesNotMatch(cookie, /Domain=/i);
});

test("CSRF cookie is readable by the same-origin client but Secure in production", () => {
  const { csrfToken } = createSessionCredentials();
  const cookie = buildCsrfCookie(csrfToken, { production: true, maxAgeSeconds: 1800 });
  assert.match(cookie, /^elrazi_csrf=/);
  assert.doesNotMatch(cookie, /HttpOnly/);
  assert.match(cookie, /; Secure/);
});

test("rejects duplicate cookie names rather than choosing an attacker-controlled value", () => {
  assert.equal(readCookie("a=1; elrazi_session=first; elrazi_session=second", "elrazi_session"), null);
  assert.equal(readCookie("a=1; elrazi_session=only", "elrazi_session"), "only");
  assert.equal(readCookie(null, "elrazi_session"), null);
});

test("CSRF requires cookie/header equality and the server-side digest", () => {
  const { csrfToken, csrfTokenHash } = createSessionCredentials();
  assert.equal(verifyCsrfRequest({ cookieToken: csrfToken, headerToken: csrfToken, storedHash: csrfTokenHash }), true);
  assert.equal(verifyCsrfRequest({ cookieToken: csrfToken, headerToken: "A".repeat(43), storedHash: csrfTokenHash }), false);
  assert.equal(verifyCsrfRequest({ cookieToken: csrfToken, headerToken: csrfToken, storedHash: Buffer.alloc(32) }), false);
});

test("logout cookies expire both credentials", () => {
  const cookies = buildExpiredSessionCookies({ production: true });
  assert.equal(cookies.length, 2);
  assert.ok(cookies.every((cookie) => cookie.includes("Max-Age=0") && cookie.includes("Secure")));
});
