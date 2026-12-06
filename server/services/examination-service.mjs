import { requirePermissions } from "../domain/rbac.mjs";

export function createExaminationService({ examinationRepository }) {
  if (!examinationRepository) throw new TypeError("examinationRepository is required.");
  const authorize = (principal, permission, scope) => {
    if (!principal?.staffId || !Array.isArray(principal.assignments)) throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
    const result = requirePermissions({ assignments: principal.assignments, permissions: [permission], collegeId: scope.college_id ?? null, departmentId: scope.department_id ?? null });
    if (!result.allowed) throw Object.assign(new Error("FORBIDDEN"), { code: "FORBIDDEN" });
  };
  return {
    async listOfferings({ principal }) {
      if (!principal?.staffId || !Array.isArray(principal.assignments)) throw Object.assign(new Error("AUTHENTICATION_REQUIRED"), { code: "AUTHENTICATION_REQUIRED" });
      const rows = await examinationRepository.listOfferings();
      return rows.filter((row) => requirePermissions({
        assignments: principal.assignments, permissions: ["exam.create"],
        collegeId: row.college_id ?? null, departmentId: row.department_id ?? null
      }).allowed).map(({ college_id, department_id, ...row }) => row);
    },
    async listForOffering({ principal, courseOfferingId }) {
      const scope = await examinationRepository.getOfferingScope({ courseOfferingId });
      if (!scope) throw Object.assign(new Error("COURSE_OFFERING_NOT_FOUND"), { code: "COURSE_OFFERING_NOT_FOUND" });
      authorize(principal, "exam.create", scope);
      const rows = await examinationRepository.listForOffering({ courseOfferingId });
      return rows.map(({ college_id, department_id, ...row }) => row);
    },
    async create({ principal, draft }) {
      const scope = await examinationRepository.getOfferingScope({ courseOfferingId: draft?.courseOfferingId });
      if (!scope) throw Object.assign(new Error("COURSE_OFFERING_NOT_FOUND"), { code: "COURSE_OFFERING_NOT_FOUND" });
      authorize(principal, "exam.create", scope);
      return examinationRepository.createDraft({ createdBy: principal.staffId, draft });
    },
    async close({ principal, examinationId }) {
      const scope = await examinationRepository.getOfferingScopeForExam?.({ examinationId });
      if (!scope) throw Object.assign(new Error("EXAM_NOT_FOUND"), { code: "EXAM_NOT_FOUND" });
      authorize(principal, "exam.close", scope);
      return examinationRepository.close({ examinationId, staffId: principal.staffId });
    },
    async activate({ principal, examinationId }) {
      const scope = await examinationRepository.getOfferingScopeForExam?.({ examinationId });
      if (!scope) throw Object.assign(new Error("EXAM_NOT_FOUND"), { code: "EXAM_NOT_FOUND" });
      authorize(principal, "exam.create", scope);
      return examinationRepository.activate({ examinationId, staffId: principal.staffId });
    }
  };
}
