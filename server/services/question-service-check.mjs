import test from "node:test";
import assert from "node:assert/strict";
import { createQuestionService } from "./question-service.mjs";

test("question permissions use repository-derived course scope, not client scope", async () => {
  let created = false;
  const service = createQuestionService({
    questionRepository: {
      getCourseScope: async () => ({ college_id: "college-real", department_id: "dept-real" }),
      getQuestionScope: async () => ({ college_id: "college-real", department_id: "dept-real" }),
      listForCourse: async () => ({ total: 0, items: [] }),
      createDraft: async () => { created = true; return { id: "q1" }; }
    }
  });
  const principal = { staffId: "staff-1", assignments: [{
    isActive: true, collegeId: "college-fake", departmentId: "dept-fake", permissions: ["question.write"]
  }] };
  await assert.rejects(() => service.create({ principal, courseId: "course-1", draft: {} }), { code: "FORBIDDEN" });
  assert.equal(created, false);
});

test("question authoring requires an authenticated staff principal", async () => {
  const service = createQuestionService({
    questionRepository: {
      getCourseScope: async () => ({ college_id: null, department_id: null }),
      getQuestionScope: async () => ({ college_id: null, department_id: null }),
      listForCourse: async () => ({ total: 0, items: [] })
    }
  });
  await assert.rejects(() => service.create({ principal: null, courseId: "course-1", draft: {} }), { code: "AUTHENTICATION_REQUIRED" });
});

test("question bank listing requires scoped question.read permission", async () => {
  let called = false;
  const service = createQuestionService({
    questionRepository: {
      getCourseScope: async () => ({ college_id: "c1", department_id: "d1" }),
      getQuestionScope: async () => ({ college_id: "c1", department_id: "d1" }),
      listForCourse: async (input) => { called = true; return input; },
      createDraft: async () => ({})
    }
  });
  await assert.rejects(service.list({
    principal: { staffId: "staff-1", assignments: [{ isActive: true, collegeId: "c1", departmentId: "d1", permissions: ["question.write"] }] },
    courseId: "course-1"
  }), { code: "FORBIDDEN" });
  assert.equal(called, false);
  const result = await service.list({
    principal: { staffId: "staff-1", assignments: [{ isActive: true, collegeId: "c1", departmentId: "d1", permissions: ["question.read"] }] },
    courseId: "course-1", limit: 500, offset: -1
  });
  assert.deepEqual(result, { courseId: "course-1", limit: 100, offset: 0 });
});

test("question draft editing requires scoped question.write permission", async () => {
  let updated = false;
  const service = createQuestionService({ questionRepository: {
    getCourseScope: async () => ({ college_id: "c1", department_id: "d1" }),
    getQuestionScope: async () => ({ college_id: "c1", department_id: "d1" }),
    listForCourse: async () => ({ total: 0, items: [] }),
    updateDraft: async (input) => { updated = true; return input; }
  }});
  const principal = { staffId: "staff-1", assignments: [{ isActive: true, collegeId: "c1", departmentId: "d1", permissions: ["question.write"] }] };
  const result = await service.updateDraft({ principal, questionId: "q1", draft: { questionText: "A valid clinical question?", options: [], correctOptionKey: "A", sourceReference: "Reference" } });
  assert.equal(updated, true);
  assert.equal(result.staffId, "staff-1");
});

test("question retirement requires a separate scoped question.retire permission", async () => {
  let retired = false;
  const service = createQuestionService({ questionRepository: {
    getCourseScope: async () => ({ college_id: "c1", department_id: "d1" }),
    getQuestionScope: async () => ({ college_id: "c1", department_id: "d1" }),
    listForCourse: async () => ({ total: 0, items: [] }),
    retire: async (input) => { retired = true; return input; }
  }});
  const writerOnly = { staffId: "staff-1", assignments: [{ isActive: true, collegeId: "c1", departmentId: "d1", permissions: ["question.write"] }] };
  await assert.rejects(() => service.retire({ principal: writerOnly, questionId: "q1" }), { code: "FORBIDDEN" });
  assert.equal(retired, false);
  const reviewer = { staffId: "staff-2", assignments: [{ isActive: true, collegeId: "c1", departmentId: "d1", permissions: ["question.retire"] }] };
  const result = await service.retire({ principal: reviewer, questionId: "q1", reason: "Outdated reference" });
  assert.equal(retired, true);
  assert.equal(result.staffId, "staff-2");
});

test("question bulk import requires scoped question.import permission", async () => {
  let imported = false;
  const service = createQuestionService({ questionRepository: {
    getCourseScope: async () => ({ college_id: "c1", department_id: "d1" }),
    getQuestionScope: async () => ({ college_id: "c1", department_id: "d1" }),
    listForCourse: async () => ({ total: 0, items: [] }),
    createBulkDrafts: async input => { imported = true; return { totalRows: input.drafts.length, importedRows: input.drafts.length }; }
  }});
  const writer = { staffId: "staff-1", assignments: [{ isActive: true, collegeId: "c1", departmentId: "d1", permissions: ["question.write"] }] };
  await assert.rejects(service.bulkCreateDrafts({ principal: writer, courseId: "course-1", sourceFilename: "questions.csv", drafts: [{}] }), { code: "FORBIDDEN" });
  assert.equal(imported, false);
  const importer = { staffId: "staff-2", assignments: [{ isActive: true, collegeId: "c1", departmentId: "d1", permissions: ["question.import"] }] };
  const result = await service.bulkCreateDrafts({ principal: importer, courseId: "course-1", sourceFilename: "questions.csv", drafts: [{ questionText: "Q" }] });
  assert.equal(result.importedRows, 1);
  assert.equal(imported, true);
});
