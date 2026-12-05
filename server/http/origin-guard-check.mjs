import test from "node:test";
import assert from "node:assert/strict";
import { isTrustedRequestOrigin } from "./origin-guard.mjs";

const allowedOrigins = new Set(["https://exam.elrazi.edu.sd", "https://www.elrazi.edu.sd"]);

test("accepts exact configured HTTPS browser origins", () => {
  assert.equal(isTrustedRequestOrigin({ headers: { origin: "https://exam.elrazi.edu.sd", "sec-fetch-site": "same-origin" } }, { allowedOrigins, production: true }), true);
});

test("rejects unconfigured, malformed, and non-HTTPS production origins", () => {
  assert.equal(isTrustedRequestOrigin({ headers: { origin: "https://evil.example" } }, { allowedOrigins, production: true }), false);
  assert.equal(isTrustedRequestOrigin({ headers: { origin: "null" } }, { allowedOrigins, production: true }), false);
  assert.equal(isTrustedRequestOrigin({ headers: { origin: "http://exam.elrazi.edu.sd" } }, { allowedOrigins, production: true }), false);
});

test("rejects cross-site browser requests without an Origin header", () => {
  assert.equal(isTrustedRequestOrigin({ headers: { "sec-fetch-site": "cross-site" } }, { allowedOrigins, production: true }), false);
});

test("allows native clients that send neither Origin nor browser fetch metadata", () => {
  assert.equal(isTrustedRequestOrigin({ headers: {} }, { allowedOrigins, production: true }), true);
});

test("rejects same-origin browser writes when the configured allowlist is empty", () => {
  assert.equal(isTrustedRequestOrigin({ headers: { origin: "https://exam.elrazi.edu.sd" } }, { allowedOrigins: new Set(), production: false }), false);
});

test("accepts only exact configured API Host values", async () => {
  const { isTrustedHost } = await import("./origin-guard.mjs");
  const allowedHosts = new Set(["exam-api.elrazi.edu.sd"]);
  assert.equal(isTrustedHost({ headers: { host: "exam-api.elrazi.edu.sd" } }, { allowedHosts, production: true }), true);
  assert.equal(isTrustedHost({ headers: { host: "evil.example" } }, { allowedHosts, production: true }), false);
  assert.equal(isTrustedHost({ headers: {} }, { allowedHosts, production: true }), false);
  assert.equal(isTrustedHost({ headers: {} }, { allowedHosts, production: false }), true);
});
