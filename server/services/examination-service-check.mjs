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

test("course offering catalogue is filtered by trusted exam.create scopes", async () => {
  const service = createExaminationService({
    examinationRepository: {
      listOfferings: async () => [
        { course_offering_id: "offering-a", college_id: "college-a", department_id: "dept-a", course_name_en: "Anatomy" },
        { course_offering_id: "offering-b", college_id: "college-b", department_id: "dept-b", course_name_en: "Physiology" }
      ],
      getOfferingScope: async ({ courseOfferingId }) => courseOfferingId === "offering-a" ? ({ college_id: "college-a", department_id: "dept-a" }) : ({ college_id: "college-b", department_id: "dept-b" }),
      listForOffering: async () => [{ id: "exam-a", college_id: "college-a", department_id: "dept-a" }]
    }
  });
  const principal = { staffId: "staff-a", assignments: [{ isActive: true, collegeId: "college-a", departmentId: "dept-a", permissions: ["exam.create"] }] };
  const offerings = await service.listOfferings({ principal });
  assert.equal(offerings.length, 1);
  assert.equal(offerings[0].course_offering_id, "offering-a");
  assert.equal("college_id" in offerings[0], false);
  const exams = await service.listForOffering({ principal, courseOfferingId: "offering-a" });
  assert.equal(exams.length, 1);
  assert.equal("department_id" in exams[0], false);
  await assert.rejects(() => service.listForOffering({ principal, courseOfferingId: "offering-b" }), { code: "FORBIDDEN" });
});

test("course offering catalogue rejects a non-staff principal", async () => {
  const service = createExaminationService({ examinationRepository: { listOfferings: async () => [] } });
  await assert.rejects(() => service.listOfferings({ principal: { type: "STUDENT", studentId: "student-1" } }), { code: "AUTHENTICATION_REQUIRED" });
});

test("examination closure requires the distinct exam.close permission and scoped assignment", async () => {
  let closed = false;
  const service = createExaminationService({ examinationRepository: {
    getOfferingScopeForExam: async ({ examinationId }) => examinationId === "exam-a" ? ({ college_id: "college-a", department_id: "dept-a" }) : null,
    close: async input => { closed = true; return { id: input.examinationId, status: "CLOSED" }; }
  }});
  const permitted = { staffId: "staff-a", assignments: [{ isActive: true, collegeId: "college-a", departmentId: "dept-a", permissions: ["exam.close"] }] };
  const result = await service.close({ principal: permitted, examinationId: "exam-a" });
  assert.equal(result.status, "CLOSED");
  assert.equal(closed, true);
  await assert.rejects(service.close({ principal: { ...permitted, assignments: [{ ...permitted.assignments[0], permissions: ["exam.create"] }] }, examinationId: "exam-a" }), { code: "FORBIDDEN" });
  await assert.rejects(service.close({ principal: permitted, examinationId: "exam-b" }), { code: "EXAM_NOT_FOUND" });
});
