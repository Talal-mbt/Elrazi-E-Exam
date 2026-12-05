/**
 * Authentication boundary for a university-approved OIDC/JWT provider.
 * Cryptographic token verification is injected; its implementation MUST validate signature,
 * allowed algorithms, issuer, audience, expiry and not-before claims. This module never trusts client role claims.
 */
export function createAuthenticationService({ tokenVerifier, accountRepository }) {
  if (!tokenVerifier || typeof tokenVerifier.verify !== "function") throw new TypeError("A trusted tokenVerifier.verify() is required.");
  if (!accountRepository || typeof accountRepository.resolvePrincipal !== "function") throw new TypeError("accountRepository.resolvePrincipal() is required.");

  return {
    async authenticateAuthorizationHeader(header) {
      if (typeof header !== "string" || !header.startsWith("Bearer ")) {
        throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
      }
      const token = header.slice(7).trim();
      if (!token) throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
      let claims;
      try { claims = await tokenVerifier.verify(token); }
      catch { throw Object.assign(new Error("INVALID_ACCESS_TOKEN"), { code: "INVALID_ACCESS_TOKEN" }); }
      if (!claims?.sub || !claims?.iss || !claims?.aud) {
        throw Object.assign(new Error("INVALID_ACCESS_TOKEN"), { code: "INVALID_ACCESS_TOKEN" });
      }
      const principal = await accountRepository.resolvePrincipal({ subject: claims.sub, issuer: claims.iss });
      if (!principal) throw Object.assign(new Error("ACCOUNT_INACTIVE_OR_UNLINKED"), { code: "ACCOUNT_INACTIVE_OR_UNLINKED" });
      if (principal.type === "STAFF" && principal.mfaRequired === true) {
        const methods = Array.isArray(claims.amr) ? claims.amr : [];
        const verifiedMfa = methods.some((method) => ["mfa", "otp", "totp", "hwk"].includes(method));
        if (!verifiedMfa) {
          throw Object.assign(new Error("MFA_REQUIRED"), { code: "MFA_REQUIRED" });
        }
      }
      return Object.freeze(principal);
    }
  };
}
