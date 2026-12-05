import test from "node:test";
import assert from "node:assert/strict";
import { createExaminationService } from "./examination-service.mjs";

test("exam permissions use trusted course-offering scope", async () => {
  let created = false;
  const service = createExaminationService({
    examinationRepository: {
      getOfferingScope: async () => ({ college_id: "real-college", department_id: "real-dept" }),
      createDraft: async () => { created = true; return { id: "exam-1" }; },
      getOfferingScopeForExam: async () => ({ college_id: "real-college", department_id: "real-dept" }),
      activate: async () => ({ status: "OPEN" })
    }
  });
  await assert.rejects(() => service.create({
    principal: { staffId: "staff-1", assignments: [{ isActive: true, collegeId: "fake", departmentId: "fake", permissions: ["exam.create"] }] },
    draft: { courseOfferingId: "offering-1" }
  }), { code: "FORBIDDEN" });
  assert.equal(created, false);
});

test("exam management requires authenticated staff", async () => {
  const service = createExaminationService({
    examinationRepository: {
      getOfferingScope: async () => ({ college_id: null, department_id: null }),
      getOfferingScopeForExam: async () => ({ college_id: null, department_id: null })
    }
  });
  await assert.rejects(() => service.create({ principal: null, draft: { courseOfferingId: "x" } }), { code: "AUTHENTICATION_REQUIRED" });
});
