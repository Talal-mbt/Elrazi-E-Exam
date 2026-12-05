import { createAccountRepository } from "./repositories/account-repository.mjs";
import { createAcademicRepository } from "./repositories/academic-repository.mjs";
import { createAttemptRepository } from "./repositories/attempt-repository.mjs";
import { createExaminationRepository } from "./repositories/examination-repository.mjs";
import { createIdentityRepository } from "./repositories/identity-repository.mjs";
import { createQuestionRepository } from "./repositories/question-repository.mjs";
import { createResultRepository } from "./repositories/result-repository.mjs";
import { createStudentRepository } from "./repositories/student-repository.mjs";
import { createAuthenticationService } from "./auth/authentication.mjs";
import { createAttemptService } from "./services/attempt-service.mjs";
import { createExamEligibilityService } from "./services/exam-eligibility-service.mjs";
import { createExaminationService } from "./services/examination-service.mjs";
import { createIdentityReviewService } from "./services/identity-review-service.mjs";
import { createQuestionService } from "./services/question-service.mjs";
import { createResultService } from "./services/result-service.mjs";
import { createStudentPortalService } from "./services/student-portal-service.mjs";
import { createConfiguredServer } from "./bootstrap.mjs";
import { createDatabaseContext } from "./db/transaction-context.mjs";
import { createRateLimiter } from "./http/rate-limiter.mjs";

/**
 * Compose the complete API from a trusted PostgreSQL pool and university OIDC verifier.
 * The verifier is deliberately injected; no development or bypass verifier is provided.
 */
export function createElraziSystem({ pool, tokenVerifier, env = process.env }) {
  if (!pool || typeof pool.query !== "function" || typeof pool.connect !== "function") {
    throw new TypeError("A PostgreSQL pool is required.");
  }
  if (!tokenVerifier || typeof tokenVerifier.verify !== "function") {
    throw new TypeError("A verified university OIDC tokenVerifier is required.");
  }

  const databaseContext = createDatabaseContext(pool);
  const rateLimiter = createRateLimiter(databaseContext.pool);
  const repositories = {
    accounts: createAccountRepository(databaseContext.pool),
    academic: createAcademicRepository(databaseContext.pool),
    attempts: createAttemptRepository(databaseContext.pool),
    examinations: createExaminationRepository(databaseContext.pool),
    identity: createIdentityRepository(databaseContext.pool),
    questions: createQuestionRepository(databaseContext.pool),
    results: createResultRepository(databaseContext.pool),
    students: createStudentRepository(databaseContext.pool)
  };
  const services = {
    authentication: createAuthenticationService({ tokenVerifier, accountRepository: repositories.accounts }),
    eligibility: createExamEligibilityService({ studentRepository: repositories.students }),
    studentPortal: createStudentPortalService({ academicRepository: repositories.academic }),
    attempts: null,
    examinations: createExaminationService({ examinationRepository: repositories.examinations }),
    identityReview: createIdentityReviewService({ identityRepository: repositories.identity }),
    questions: createQuestionService({ questionRepository: repositories.questions }),
    results: createResultService({ resultRepository: repositories.results })
  };
  services.attempts = createAttemptService({
    attemptRepository: repositories.attempts,
    eligibilityService: services.eligibility
  });

  const server = createConfiguredServer({
    env,
    databasePool: pool,
    authenticationService: services.authentication,
    attemptService: services.attempts,
    studentPortalService: services.studentPortal,
    questionService: services.questions,
    examinationService: services.examinations,
    resultService: services.results,
    identityReviewService: services.identityReview,
    serviceMode: "configured",
    transactionContext: databaseContext,
    rateLimiter
  });
  return { server, repositories, services, transactionContext: databaseContext, rateLimiter };
}
