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
