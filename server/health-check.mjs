import test from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "./app.mjs";

async function withServer(options, run) {
  const server = createAppServer(options);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test("liveness is available without database configuration", async () => {
  await withServer({ env: {} }, async (base) => {
    const response = await fetch(`${base}/health/live`);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, "ok");
  });
});

test("readiness fails closed until database configuration exists", async () => {
  await withServer({ env: {} }, async (base) => {
    const response = await fetch(`${base}/health/ready`);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).status, "not_ready");
  });
});

test("readiness does not trust a connection string without a pool", async () => {
  await withServer({ env: { DATABASE_URL: "postgresql://configured-placeholder" } }, async (base) => {
    const response = await fetch(`${base}/health/ready`);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).checks.database, "configured_not_connected");
  });
});

test("unknown routes and unsupported methods are rejected", async () => {
  await withServer({ env: {} }, async (base) => {
    assert.equal((await fetch(`${base}/unknown`)).status, 404);
    assert.equal((await fetch(`${base}/health/live`, { method: "POST" })).status, 405);
  });
});

test("readiness succeeds only after the database pool answers a query", async () => {
  await withServer({ env: { DATABASE_URL: "configured" }, databasePool: { query: async () => ({ rows: [{ "?column?": 1 }] }) } }, async (base) => {
    const response = await fetch(`${base}/health/ready`);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).checks.database, "connected");
  });
});

test("readiness hides database failure details", async () => {
  await withServer({ env: {}, databasePool: { query: async () => { throw new Error("private connection details"); } } }, async (base) => {
    const response = await fetch(`${base}/health/ready`);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).checks.database, "unavailable");
  });
});

test("fully composed server identifies its configured mode", async () => {
  await withServer({ env: {}, serviceMode: "configured" }, async (base) => {
    const response = await fetch(`${base}/health/live`);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).mode, "configured");
  });
});
