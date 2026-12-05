export function assertDemoSeedAllowed({ environment, confirmation, databaseName }) {
  if (environment !== "development" || confirmation !== "CONFIRM_DEMO_ONLY") {
    throw new Error("Demo seed blocked: explicit development confirmation is required.");
  }
  if (typeof databaseName !== "string" || !/(^|[_-])demo($|[_-])/i.test(databaseName)) {
    throw new Error("Demo seed blocked: target database name must explicitly contain a demo segment.");
  }
  return true;
}
