const fail = (code) => Object.assign(new Error(code), { code });

export function createAuditLogService({ auditRepository }) {
  if (!auditRepository || typeof auditRepository.listScopedEvents !== "function") {
    throw new TypeError("auditRepository.listScopedEvents is required.");
  }
  return Object.freeze({
    async list({ principal, eventCode = "", outcome = null, limit = 25, offset = 0 }) {
      if (!principal?.staffId || !Array.isArray(principal.assignments)) throw fail("AUTHENTICATION_REQUIRED");
      if (typeof eventCode !== "string" || eventCode.length > 80 ||
          (outcome !== null && !["SUCCESS", "DENIED", "FAILURE"].includes(outcome)) ||
          !Number.isInteger(limit) || limit < 1 || limit > 100 ||
          !Number.isInteger(offset) || offset < 0 || offset > 100000) throw fail("INVALID_AUDIT_QUERY");
      const scopes = principal.assignments.filter((a) => a?.isActive === true &&
        Array.isArray(a.permissions) && a.permissions.includes("audit.read"))
        .map(({ collegeId = null, departmentId = null }) => ({ collegeId, departmentId }));
      if (!scopes.length) throw fail("FORBIDDEN");
      const result = await auditRepository.listScopedEvents({
        staffId: principal.staffId, scopes, eventCode: eventCode.trim(), outcome, limit, offset
      });
      return { items: result.items.map((item) => ({
        id: item.id, eventCode: item.eventCode, outcome: item.outcome,
        requestId: item.requestId, createdAt: item.createdAt,
        actorDisplayName: item.actorDisplayName, targetDisplayName: item.targetDisplayName
      })), limit, offset, hasMore: result.hasMore };
    }
  });
}
