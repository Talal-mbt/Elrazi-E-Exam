import { createAppServer } from "./app.mjs";
import { createAttemptRouteHandler } from "./http/attempt-routes.mjs";

/**
 * Production composition root. All dependencies are explicit so no default or
 * insecure token verifier/database credentials can silently be selected.
 */
export function createConfiguredServer({ env, authenticationService, attemptService }) {
  if (!authenticationService || !attemptService) {
    throw new TypeError("A configured authenticationService and attemptService are required.");
  }
  const attemptRouteHandler = createAttemptRouteHandler({ authenticationService, attemptService });
  return createAppServer({ env, attemptRouteHandler });
}
