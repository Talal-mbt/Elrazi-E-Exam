export type ApiEnvelope<T> = { data: T };
export type AcademicProfile = {
  student_id: string;
  student_number: string;
  academic_status: string;
  college_name_ar?: string | null;
  college_name_en?: string | null;
  department_name_ar?: string | null;
  department_name_en?: string | null;
  programme_name_ar?: string | null;
  programme_name_en?: string | null;
  cohort_name?: string | null;
  current_academic_year?: number | null;
  current_semester?: string | null;
  academic_year?: string | null;
  courses: Array<{ id: string; name_ar?: string; name_en?: string; status: string; semester: string }>;
};
export type AvailableExamination = {
  id: string;
  title: string;
  course_name: string;
  opens_at: string | null;
  closes_at: string | null;
  duration_seconds: number;
  max_attempts: number;
  status: string;
  attempts_remaining: number;
};
export type PublishedResult = {
  examination_id: string;
  examination_title: string;
  student_number: string;
  course_name: string;
  cohort_name: string | null;
  semester_name: string;
  academic_year: string;
  score: number;
  grade: string;
  published_at: string;
};

export type AttemptQuestion = {
  id: string;
  position: number;
  stem: string;
  options: Array<{ key: string; text: string }>;
};

export type StartedAttempt = {
  id: string;
  attempt_number: number;
  started_at: string;
  deadline_at: string;
  status: "IN_PROGRESS";
  examinationId: string;
  title: string;
  resumed?: boolean;
  questions: AttemptQuestion[];
};

export type SavedAttemptAnswer = {
  attempt_id: string;
  question_id: string;
  selected_option_key: string;
  is_flagged: boolean;
  saved_at: string;
};

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

// Access tokens stay in memory only. Production login is delegated to the university OIDC provider.
let accessToken: string | null = null;
export function setApiAccessToken(token: string | null) {
  accessToken = token;
}
export function clearApiAccessToken() {
  accessToken = null;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (init.body !== undefined) headers.set("Content-Type", "application/json");
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  const response = await fetch(path, {
    ...init,
    headers,
    credentials: "same-origin",
    cache: "no-store"
  });
  const payload = await response.json().catch(() => ({})) as Partial<ApiEnvelope<T>> & { error?: string };
  if (!response.ok) {
    throw new ApiError(payload.error ?? "REQUEST_FAILED", response.status, payload.error ?? "REQUEST_FAILED");
  }
  if (!("data" in payload)) throw new ApiError("INVALID_API_RESPONSE", response.status, "INVALID_API_RESPONSE");
  return payload.data as T;
}

export const studentApi = {
  academicProfile: () => request<AcademicProfile>("/v1/me/academic-profile"),
  examinations: () => request<AvailableExamination[]>("/v1/me/examinations"),
  publishedResults: () => request<PublishedResult[]>("/v1/me/results"),
  startOrResumeAttempt: (examinationId: string) =>
    request<StartedAttempt>(`/v1/examinations/${encodeURIComponent(examinationId)}/attempts`, {
      method: "POST",
      body: "{}"
    }),
  saveAttemptAnswer: (
    attemptId: string,
    questionId: string,
    answer: { selectedOptionKey: string; flagged?: boolean },
    idempotencyKey: string
  ) => request<SavedAttemptAnswer>(
    `/v1/attempts/${encodeURIComponent(attemptId)}/answers/${encodeURIComponent(questionId)}`,
    {
      method: "PUT",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(answer)
    }
  ),
  submitAttempt: (attemptId: string) =>
    request<{ attemptId: string; status: string; submittedAt: string }>(
      `/v1/attempts/${encodeURIComponent(attemptId)}/submit`,
      { method: "POST", body: "{}" }
    )
};

export const adminApi = {
  createQuestion: (courseId: string, draft: unknown) =>
    request<{ id: string }>(`/v1/admin/courses/${encodeURIComponent(courseId)}/questions`, { method: "POST", body: JSON.stringify(draft) }),
  submitQuestion: (questionId: string) =>
    request(`/v1/admin/questions/${encodeURIComponent(questionId)}/submit`, { method: "POST", body: "{}" }),
  approveQuestion: (questionId: string) =>
    request(`/v1/admin/questions/${encodeURIComponent(questionId)}/approve`, { method: "POST", body: "{}" }),
  createExamination: (draft: unknown) =>
    request<{ id: string }>("/v1/admin/examinations", { method: "POST", body: JSON.stringify(draft) }),
  activateExamination: (examId: string) =>
    request(`/v1/admin/examinations/${encodeURIComponent(examId)}/activate`, { method: "POST", body: "{}" }),
  publishResults: (examId: string) =>
    request(`/v1/admin/examinations/${encodeURIComponent(examId)}/publish-results`, { method: "POST", body: "{}" }),
  decideIdentityCase: (caseId: string, decision: { expectedStatus: string; nextStatus: string; studentId?: string; reason?: string }) =>
    request(`/v1/admin/identity-cases/${encodeURIComponent(caseId)}/decision`, { method: "POST", body: JSON.stringify(decision) })
};
