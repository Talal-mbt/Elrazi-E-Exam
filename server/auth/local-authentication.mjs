import { randomBytes } from "node:crypto";
import { createSessionCredentials, hashSessionToken, readCookie, verifyCsrfRequest } from "./local-session.mjs";
import {
  findTotpStep, verifyRecoveryCode, generateTotpSecret,
  createTotpProvisioningUri, generateRecoveryCodes
} from "./totp.mjs";

const fail = (code) => Object.assign(new Error(code), { code });
const SESSION_IDLE_SECONDS = 30 * 60;
const SESSION_ABSOLUTE_SECONDS = 12 * 60 * 60;
const MFA_ENROLLMENT_SECONDS = 10 * 60;

function accountPrincipal(account) {
  if (account.accountType === "STUDENT") {
    if (!account.studentId || account.academicStatus === "WITHDRAWN") throw fail("ACCOUNT_INACTIVE_OR_UNLINKED");
    return Object.freeze({ type: "STUDENT", studentId: account.studentId, studentNumber: account.studentNumber ?? null });
  }
  if (account.accountType === "STAFF") {
    if (!account.staffId || account.staffActive !== true) throw fail("ACCOUNT_INACTIVE_OR_UNLINKED");
    return Object.freeze({
      type: "STAFF",
      staffId: account.staffId,
      displayName: account.displayName ?? "",
      mfaRequired: true,
      assignments: Array.isArray(account.assignments) ? account.assignments : []
    });
  }
  throw fail("ACCOUNT_INACTIVE_OR_UNLINKED");
}

function enrollmentPrincipal(account) {
  if (account.accountType !== "STAFF" || !account.staffId || account.staffActive !== true) {
    throw fail("ACCOUNT_INACTIVE_OR_UNLINKED");
  }
  return Object.freeze({
    type: "STAFF",
    staffId: account.staffId,
    displayName: account.displayName ?? "",
    mfaRequired: true,
    assignments: []
  });
}

/**
 * First-party Elrazi identity authentication.
 * Staff without MFA receive a restricted ENROLLMENT session only. No administrative
 * or examination API may be used until the pending TOTP factor is verified.
 */
export function createLocalAuthenticationService({
  identityRepository,
  passwordHasher,
  encryptionProvider = null,
  clock = Date.now,
  random = randomBytes,
  idleSeconds = SESSION_IDLE_SECONDS,
  absoluteSeconds = SESSION_ABSOLUTE_SECONDS
}) {
  const requiredMethods = [
    "findForAuthentication", "recordFailedLogin", "recordSuccessfulLogin",
    "acceptTotpStep", "consumeRecoveryCode", "createSession", "findActiveSession",
    "touchSession", "revokeSession", "findForPasswordChange", "changePassword",
    "createMfaEnrollmentChallenge", "findMfaEnrollmentChallenge",
    "recordMfaEnrollmentFailure", "completeMfaEnrollment"
  ];
  if (!identityRepository || requiredMethods.some((method) => typeof identityRepository[method] !== "function")) {
    throw new TypeError("A complete local identity repository is required.");
  }
  if (!passwordHasher || typeof passwordHasher.hash !== "function" || typeof passwordHasher.verify !== "function") {
    throw new TypeError("An Argon2id password hasher is required.");
  }
  if (typeof clock !== "function" || !Number.isInteger(idleSeconds) || idleSeconds < 60 ||
      !Number.isInteger(absoluteSeconds) || absoluteSeconds < idleSeconds) {
    throw new TypeError("Invalid local session configuration.");
  }

  const dummyHashPromise = passwordHasher.hash(random(32).toString("hex") + "ElraziDummy!");

  async function login({
    identifier, password, totpCode, recoveryCode, ipFingerprint = null, userAgentFingerprint = null
  }) {
    if (typeof identifier !== "string" || !identifier.trim() || identifier.length > 256 ||
        typeof password !== "string") throw fail("INVALID_CREDENTIALS");
    const normalized = identifier.trim().toLowerCase();
    const account = await identityRepository.findForAuthentication(normalized);
    if (!account) {
      await passwordHasher.verify(password, await dummyHashPromise);
      throw fail("INVALID_CREDENTIALS");
    }

    const passwordValid = await passwordHasher.verify(password, account.passwordHash);
    const now = clock();
    const lockedUntil = account.lockedUntil ? new Date(account.lockedUntil).getTime() : 0;
    if (!passwordValid) {
      await identityRepository.recordFailedLogin(account.id);
      throw fail("INVALID_CREDENTIALS");
    }
    if (account.status !== "ACTIVE" || (lockedUntil && lockedUntil > now)) {
      throw fail("INVALID_CREDENTIALS");
    }

    let authLevel = "PASSWORD";
    if (account.accountType === "STAFF") {
      if (!account.mfaEnabled) {
        if (!encryptionProvider || typeof encryptionProvider.encrypt !== "function" || typeof encryptionProvider.decrypt !== "function") {
          throw fail("STAFF_MFA_UNAVAILABLE");
        }
        authLevel = "ENROLLMENT";
      } else {
        if (!account.mfaSecretCiphertext || !account.mfaSecretNonce || !account.mfaSecretKeyVersion ||
            !encryptionProvider || typeof encryptionProvider.decrypt !== "function") {
          throw fail("STAFF_MFA_UNAVAILABLE");
        }
        const context = {
          purpose: "elrazi-identity-totp",
          entityType: "IDENTITY_ACCOUNT",
          mappingVersion: "account:" + account.id
        };
        const secret = await encryptionProvider.decrypt({
          ciphertext: account.mfaSecretCiphertext,
          nonce: account.mfaSecretNonce,
          keyVersion: account.mfaSecretKeyVersion
        }, context);

        if (typeof totpCode === "string" && totpCode.length) {
          const step = findTotpStep(secret, totpCode, {
            timestamp: now,
            lastAcceptedStep: account.mfaLastAcceptedStep
          });
          if (step === null || !(await identityRepository.acceptTotpStep(account.id, step))) {
            await identityRepository.recordFailedLogin(account.id);
            throw fail("MFA_INVALID_OR_REPLAYED");
          }
        } else if (typeof recoveryCode === "string" && recoveryCode.length) {
          const hashes = Array.isArray(account.mfaRecoveryHashes) ? account.mfaRecoveryHashes : [];
          const matchingHash = hashes.find((hash) => verifyRecoveryCode(recoveryCode, hash));
          if (!matchingHash || !(await identityRepository.consumeRecoveryCode(account.id, matchingHash))) {
            await identityRepository.recordFailedLogin(account.id);
            throw fail("MFA_INVALID_OR_REPLAYED");
          }
        } else {
          throw fail("MFA_REQUIRED");
        }
        authLevel = "MFA";
      }
    }

    const principal = authLevel === "ENROLLMENT" ? enrollmentPrincipal(account) : accountPrincipal(account);
    const credentials = createSessionCredentials({ random });
    const createdAt = now;
    const absoluteExpiresAt = new Date(createdAt + absoluteSeconds * 1000);
    const idleExpiresAt = new Date(Math.min(createdAt + idleSeconds * 1000, absoluteExpiresAt.getTime()));
    const session = await identityRepository.createSession({
      accountId: account.id,
      tokenHash: credentials.tokenHash,
      csrfTokenHash: credentials.csrfTokenHash,
      authLevel,
      idleExpiresAt,
      absoluteExpiresAt,
      ipFingerprint,
      userAgentFingerprint
    });
    await identityRepository.recordSuccessfulLogin(account.id);
    return Object.freeze({
      sessionId: session.id,
      sessionToken: credentials.sessionToken,
      csrfToken: credentials.csrfToken,
      authLevel,
      principal,
      mustChangePassword: account.mustChangePassword === true,
      idleExpiresAt: idleExpiresAt.toISOString(),
      absoluteExpiresAt: absoluteExpiresAt.toISOString()
    });
  }

  async function authenticateSession(sessionToken, { csrfCookieToken, csrfHeaderToken, requireCsrf = false } = {}) {
    const tokenHash = hashSessionToken(sessionToken);
    if (!tokenHash) throw fail("AUTHENTICATION_REQUIRED");
    const session = await identityRepository.findActiveSession(tokenHash);
    const now = clock();
    if (!session || session.revokedAt || session.accountStatus !== "ACTIVE" || session.linkedRecordActive === false ||
        new Date(session.idleExpiresAt).getTime() <= now ||
        new Date(session.absoluteExpiresAt).getTime() <= now) {
      throw fail("AUTHENTICATION_REQUIRED");
    }
    if (requireCsrf && !verifyCsrfRequest({
      cookieToken: csrfCookieToken,
      headerToken: csrfHeaderToken,
      storedHash: session.csrfTokenHash
    })) throw fail("CSRF_VALIDATION_FAILED");

    const nextIdleExpiry = new Date(Math.min(now + idleSeconds * 1000, new Date(session.absoluteExpiresAt).getTime()));
    if (!(await identityRepository.touchSession(session.id, nextIdleExpiry))) throw fail("AUTHENTICATION_REQUIRED");
    return Object.freeze({
      principal: session.principal,
      authLevel: session.authLevel,
      sessionId: session.id,
      accountId: session.accountId,
      mustChangePassword: session.mustChangePassword === true
    });
  }

  async function authenticateRequest(request) {
    const production = process.env.NODE_ENV === "production";
    const sessionCookieName = production ? "__Host-elrazi_session" : "elrazi_session";
    const cookies = request?.headers?.cookie;
    const sessionToken = readCookie(cookies, sessionCookieName);
    const unsafe = !["GET", "HEAD", "OPTIONS"].includes(String(request?.method ?? "GET").toUpperCase());
    const csrfToken = readCookie(cookies, "elrazi_csrf");
    const session = await authenticateSession(sessionToken, {
      csrfCookieToken: csrfToken,
      csrfHeaderToken: request?.headers?.["x-csrf-token"],
      requireCsrf: unsafe
    });
    return Object.freeze({ ...session, sessionToken, csrfToken });
  }

  async function changePassword({ sessionId, currentPassword, newPassword }) {
    if (typeof sessionId !== "string" || typeof currentPassword !== "string" || typeof newPassword !== "string") {
      throw fail("PASSWORD_INVALID");
    }
    const account = await identityRepository.findForPasswordChange(sessionId);
    if (!account || account.status !== "ACTIVE" ||
        !(await passwordHasher.verify(currentPassword, account.passwordHash))) throw fail("INVALID_CREDENTIALS");
    const passwordHash = await passwordHasher.hash(newPassword);
    const changed = await identityRepository.changePassword({ accountId: account.id, sessionId, passwordHash });
    if (!changed) throw fail("PASSWORD_CHANGE_FAILED");
    return Object.freeze({ changed: true, mustChangePassword: false });
  }

  async function startMfaEnrollment({ sessionId, accountId, principal, authLevel, requestId = null }) {
    if (authLevel !== "ENROLLMENT" || typeof sessionId !== "string" || typeof accountId !== "string" ||
        principal?.type !== "STAFF" || typeof principal.staffId !== "string") throw fail("MFA_ENROLLMENT_REQUIRED");
    if (!encryptionProvider || typeof encryptionProvider.encrypt !== "function" || typeof encryptionProvider.decrypt !== "function") throw fail("STAFF_MFA_UNAVAILABLE");

    const secret = generateTotpSecret({ random });
    const context = {
      purpose: "elrazi-identity-totp",
      entityType: "IDENTITY_ACCOUNT",
      mappingVersion: "account:" + accountId
    };
    const envelope = await encryptionProvider.encrypt(secret, context);
    if (!Buffer.isBuffer(envelope?.ciphertext) || !Buffer.isBuffer(envelope?.nonce) ||
        envelope.nonce.length !== 12 || typeof envelope?.keyVersion !== "string" || !envelope.keyVersion) {
      throw fail("STAFF_MFA_UNAVAILABLE");
    }

    const challengeToken = random(32).toString("base64url");
    const challengeHash = hashSessionToken(challengeToken);
    if (!challengeHash) throw fail("MFA_ENROLLMENT_UNAVAILABLE");
    const expiresAt = new Date(clock() + MFA_ENROLLMENT_SECONDS * 1000);
    const challenge = await identityRepository.createMfaEnrollmentChallenge({
      accountId,
      challengeHash,
      pendingSecretCiphertext: envelope.ciphertext,
      pendingSecretNonce: envelope.nonce,
      pendingSecretKeyVersion: envelope.keyVersion,
      expiresAt,
      requestId
    });
    if (!challenge) throw fail("MFA_ENROLLMENT_UNAVAILABLE");

    return Object.freeze({
      challengeToken,
      secret,
      provisioningUri: createTotpProvisioningUri({
        secret,
        accountLabel: principal.displayName || principal.staffId,
        issuer: "Elrazi University"
      }),
      expiresAt: expiresAt.toISOString()
    });
  }

  async function verifyMfaEnrollment({
    sessionId, accountId, principal, authLevel, challengeToken, code, requestId = null
  }) {
    if (authLevel !== "ENROLLMENT" || typeof sessionId !== "string" || typeof accountId !== "string" ||
        principal?.type !== "STAFF" || typeof principal.staffId !== "string") throw fail("MFA_ENROLLMENT_REQUIRED");
    const challengeHash = hashSessionToken(challengeToken);
    if (!challengeHash) throw fail("MFA_ENROLLMENT_CHALLENGE_INVALID");
    const challenge = await identityRepository.findMfaEnrollmentChallenge({ accountId, challengeHash });
    if (!challenge) throw fail("MFA_ENROLLMENT_CHALLENGE_INVALID");
    if (!encryptionProvider || typeof encryptionProvider.decrypt !== "function") throw fail("STAFF_MFA_UNAVAILABLE");

    const context = {
      purpose: "elrazi-identity-totp",
      entityType: "IDENTITY_ACCOUNT",
      mappingVersion: "account:" + accountId
    };
    const secret = await encryptionProvider.decrypt({
      ciphertext: challenge.pendingSecretCiphertext,
      nonce: challenge.pendingSecretNonce,
      keyVersion: challenge.pendingSecretKeyVersion
    }, context);
    const step = findTotpStep(secret, code, { timestamp: clock(), lastAcceptedStep: null });
    if (step === null) {
      await identityRepository.recordMfaEnrollmentFailure({ accountId, challengeHash, requestId });
      await identityRepository.recordFailedLogin(accountId);
      throw fail("MFA_INVALID_OR_REPLAYED");
    }

    const { recoveryCodes, recoveryHashes } = generateRecoveryCodes({ random });
    const completed = await identityRepository.completeMfaEnrollment({
      accountId, sessionId, challengeHash, step, recoveryHashes, requestId
    });
    if (!completed) throw fail("MFA_ENROLLMENT_CHALLENGE_INVALID");
    return Object.freeze({ enrolled: true, recoveryCodes });
  }

  async function logout(sessionToken) {
    const tokenHash = hashSessionToken(sessionToken);
    if (!tokenHash) return false;
    return identityRepository.revokeSession(tokenHash, "USER_LOGOUT");
  }

  return Object.freeze({
    login, authenticateSession, authenticateRequest, changePassword,
    startMfaEnrollment, verifyMfaEnrollment, logout
  });
}
