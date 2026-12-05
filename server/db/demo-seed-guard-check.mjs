import test from "node:test";
import assert from "node:assert/strict";
import { assertDemoSeedAllowed } from "./demo-seed-guard.mjs";

test("demo seed requires explicit development confirmation and demo database", () => {
  assert.equal(assertDemoSeedAllowed({
    environment: "development",
    confirmation: "CONFIRM_DEMO_ONLY",
    databaseName: "elrazi_e_exam_demo"
  }), true);
});

test("demo seed refuses production mode even when the database name contains demo", () => {
  assert.throws(() => assertDemoSeedAllowed({
    environment: "production",
    confirmation: "CONFIRM_DEMO_ONLY",
    databaseName: "elrazi_demo"
  }));
});

test("demo seed refuses an ordinary database name", () => {
  assert.throws(() => assertDemoSeedAllowed({
    environment: "development",
    confirmation: "CONFIRM_DEMO_ONLY",
    databaseName: "elrazi_university"
  }));
});

test("demo seed refuses missing explicit confirmation", () => {
  assert.throws(() => assertDemoSeedAllowed({
    environment: "development",
    confirmation: "",
    databaseName: "elrazi_demo"
  }));
});
