import { createAppServer } from "./app.mjs";
import { createApiRouteHandler } from "./http/api-routes.mjs";

/**
 * Explicit composition root. Configure PostgreSQL and the university-approved
 * identity provider outside this module; never silently enable a demo verifier.
 */
export function createConfiguredServer({
  env, authenticationService, attemptService, studentPortalService,
  questionService, examinationService, resultService, identityReviewService, studentAdminService = null, staffDirectoryService = null, databasePool, transactionContext = null, rateLimiter = null, preAuthRateLimiter = null, serviceMode = "configured"
}) {
  const apiRouteHandler = createApiRouteHandler({
    authenticationService, attemptService, studentPortalService,
    questionService, examinationService, resultService, identityReviewService, studentAdminService, staffDirectoryService, transactionContext, rateLimiter, preAuthRateLimiter
  });
  return createAppServer({ env, attemptRouteHandler: apiRouteHandler, databasePool, serviceMode });
}
