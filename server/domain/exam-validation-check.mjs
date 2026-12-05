import test from "node:test";
import assert from "node:assert/strict";
import { validateExamDraft } from "./exam-validation.mjs";

const base = { courseOfferingId:"co-1", title:"Final examination", questionCount:200, durationSeconds:7200, maxAttempts:1, selectionMode:"FIXED", questionIds:Array.from({length:200},(_,i)=>"q-"+i) };
test("accepts standard 200-question exam configuration",()=>assert.equal(validateExamDraft(base).valid,true));
test("rejects non-200 exams and invalid time windows",()=>{
  const result=validateExamDraft({...base,questionCount:100,opensAt:"2026-01-02",closesAt:"2026-01-01"});
  assert.ok(result.errors.includes("QUESTION_COUNT_MUST_BE_200"));
  assert.ok(result.errors.includes("INVALID_EXAM_WINDOW"));
});
test("rejects duplicate fixed question ids",()=>assert.ok(validateExamDraft({...base,questionIds:[...base.questionIds.slice(0,199),"q-0"]}).errors.includes("DUPLICATE_QUESTION_IDS")));

test("random exam selection requires at least 200 and caps pool at 1000", () => {
  const pool = Array.from({ length: 250 }, (_, i) => "random-q-" + i);
  assert.equal(validateExamDraft({ ...base, selectionMode: "RANDOM", questionIds: pool }).valid, true);
  assert.ok(validateExamDraft({ ...base, selectionMode: "RANDOM", questionIds: pool.slice(0, 199) }).errors.includes("RANDOM_POOL_REQUIRES_200_QUESTIONS"));
  const tooLarge = Array.from({ length: 1001 }, (_, i) => "random-q-" + i);
  assert.ok(validateExamDraft({ ...base, selectionMode: "RANDOM", questionIds: tooLarge }).errors.includes("QUESTION_POOL_TOO_LARGE"));
});

test("supports administrator-configured attempts and independent randomization settings", () => {
  const configured = validateExamDraft({
    ...base,
    maxAttempts: 4,
    questionOrderRandomized: false,
    optionOrderRandomized: true
  });
  assert.equal(configured.valid, true);
  assert.equal(configured.value.maxAttempts, 4);
  assert.equal(configured.value.questionOrderRandomized, false);
  assert.equal(configured.value.optionOrderRandomized, true);
  assert.ok(validateExamDraft({ ...base, maxAttempts: 11 }).errors.includes("INVALID_MAX_ATTEMPTS"));
});
