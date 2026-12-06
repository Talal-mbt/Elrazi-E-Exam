import { createIdentityAccountRepository } from "./auth/identity-account-repository.mjs";
import { createAcademicRepository } from "./repositories/academic-repository.mjs";
import { createAttemptRepository } from "./repositories/attempt-repository.mjs";
import { createExaminationRepository } from "./repositories/examination-repository.mjs";
import { createIdentityRepository } from "./repositories/identity-repository.mjs";
import { createQuestionRepository } from "./repositories/question-repository.mjs";
import { createResultRepository } from "./repositories/result-repository.mjs";
import { createStudentRepository } from "./repositories/student-repository.mjs";
import { createStaffRepository } from "./repositories/staff-repository.mjs";
import { createAuditRepository } from "./repositories/audit-repository.mjs";
import { createLocalAuthenticationService } from "./auth/local-authentication.mjs";
import { createPasswordHasher } from "./auth/password-hasher.mjs";
import { createAttemptService } from "./services/attempt-service.mjs";
import { createExamEligibilityService } from "./services/exam-eligibility-service.mjs";
import { createExaminationService } from "./services/examination-service.mjs";
import { createIdentityReviewService } from "./services/identity-review-service.mjs";
import { createQuestionService } from "./services/question-service.mjs";
import { createResultService } from "./services/result-service.mjs";
import { createStudentPortalService } from "./services/student-portal-service.mjs";
import { createStudentAdminService } from "./services/student-admin-service.mjs";
import { createStaffDirectoryService } from "./services/staff-directory-service.mjs";
import { createAuditLogService } from "./services/audit-log-service.mjs";
import { createConfiguredServer } from "./bootstrap.mjs";
import { createDatabaseContext } from "./db/transaction-context.mjs";
import { createRateLimiter } from "./http/rate-limiter.mjs";
import { createPreAuthRateLimiter } from "./auth/pre-auth-rate-limiter.mjs";

/**
 * Compose the exam API around first-party Elrazi local identity accounts.
 * Staff TOTP requires an injected KMS-backed envelope provider; no local key fallback exists.
 */
export function createElraziSystem({ pool, encryptionProvider = null, passwordHasher = createPasswordHasher(), env = process.env }) {
  if (!pool || typeof pool.query !== "function" || typeof pool.connect !== "function") {
    throw new TypeError("A PostgreSQL pool is required.");
  }

  const databaseContext = createDatabaseContext(pool);
  const rateLimiter = createRateLimiter(databaseContext.pool);
  const preAuthRateLimiter = createPreAuthRateLimiter({
    pool: databaseContext.pool,
    fingerprintProvider: encryptionProvider,
    trustedProxyIps: String(env.API_TRUSTED_PROXY_IPS ?? "").split(",").map(value => value.trim()).filter(Boolean)
  });
  const repositories = {
    identityAccounts: createIdentityAccountRepository(databaseContext.pool),
    academic: createAcademicRepository(databaseContext.pool),
    attempts: createAttemptRepository(databaseContext.pool),
    examinations: createExaminationRepository(databaseContext.pool),
    identity: createIdentityRepository(databaseContext.pool),
    questions: createQuestionRepository(databaseContext.pool),
    results: createResultRepository(databaseContext.pool),
    students: createStudentRepository(databaseContext.pool),
    staff: createStaffRepository(databaseContext.pool),
    audit: createAuditRepository(databaseContext.pool)
  };
  const services = {
    authentication: createLocalAuthenticationService({ identityRepository: repositories.identityAccounts, passwordHasher, encryptionProvider }),
    eligibility: createExamEligibilityService({ studentRepository: repositories.students }),
    studentPortal: createStudentPortalService({ academicRepository: repositories.academic }),
    studentAdmin: createStudentAdminService({ studentRepository: repositories.students }),
    staffDirectory: createStaffDirectoryService({ staffRepository: repositories.staff, passwordHasher }),
    auditLog: createAuditLogService({ auditRepository: repositories.audit }),
    attempts: null,
    examinations: createExaminationService({ examinationRepository: repositories.examinations }),
    identityReview: createIdentityReviewService({ identityRepository: repositories.identity }),
    questions: createQuestionService({ questionRepository: repositories.questions }),
    results: createResultService({ resultRepository: repositories.results, attemptRepository: repositories.attempts })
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
    studentAdminService: services.studentAdmin,
    staffDirectoryService: services.staffDirectory,
    auditLogService: services.auditLog,
    serviceMode: "configured",
    transactionContext: databaseContext,
    rateLimiter,
    preAuthRateLimiter
  });
  return { server, repositories, services, transactionContext: databaseContext, rateLimiter, preAuthRateLimiter };
}
