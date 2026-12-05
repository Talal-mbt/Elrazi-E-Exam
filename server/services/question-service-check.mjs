import test from "node:test";
import assert from "node:assert/strict";
import { createQuestionService } from "./question-service.mjs";

test("question permissions use repository-derived course scope, not client scope", async () => {
  let created = false;
  const service = createQuestionService({
    questionRepository: {
      getCourseScope: async () => ({ college_id: "college-real", department_id: "dept-real" }),
      getQuestionScope: async () => ({ college_id: "college-real", department_id: "dept-real" }),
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
      getQuestionScope: async () => ({ college_id: null, department_id: null })
    }
  });
  await assert.rejects(() => service.create({ principal: null, courseId: "course-1", draft: {} }), { code: "AUTHENTICATION_REQUIRED" });
});
