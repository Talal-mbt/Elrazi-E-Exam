import test from "node:test";
import assert from "node:assert/strict";
import { securityHeaders } from "./security-headers.mjs";

test("security headers deny content by default and prevent framing", () => {
  const headers = securityHeaders();
  assert.match(headers["content-security-policy"], /default-src 'none'/);
  assert.equal(headers["x-frame-options"], "DENY");
  assert.equal(headers["x-content-type-options"], "nosniff");
  assert.equal(headers["cache-control"], "no-store");
  assert.equal(headers["strict-transport-security"], undefined);
});

test("HSTS is enabled only for production responses", () => {
  assert.equal(securityHeaders({ production: true })["strict-transport-security"], "max-age=63072000; includeSubDomains");
});
