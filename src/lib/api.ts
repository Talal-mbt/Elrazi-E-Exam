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
  server_now: string;
  status: "IN_PROGRESS";
  examinationId: string;
  title: string;
  resumed?: boolean;
  questions: AttemptQuestion[];
  savedAnswers: Array<{ question_id: string; selected_option_key: string | null; is_flagged: boolean; saved_at: string }>;
};

export type SavedAttemptAnswer = {
  attempt_id: string;
  question_id: string;
  selected_option_key: string | null;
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

export type AuthPrincipal = {
  type: "STUDENT" | "STAFF";
  studentId?: string;
  studentNumber?: string | null;
  staffId?: string;
  displayName?: string;
  assignments?: Array<{ roleCode: string; isActive?: boolean; collegeId?: string | null; departmentId?: string | null; permissions?: string[] }>;
};
export type AuthSession = { principal: AuthPrincipal; authLevel: "PASSWORD" | "MFA" | "ENROLLMENT"; mustChangePassword: boolean };

let accessToken: string | null = null;
let currentSession: AuthSession | null = null;
export function setApiSession(session: AuthSession | null) { currentSession = session; }
export function getApiSession() { return currentSession; }
export function setApiAccessToken(token: string | null) {
  accessToken = token;
}
export function clearApiAccessToken() { accessToken = null; currentSession = null; }
export function hasApiAccessToken() { return accessToken !== null || currentSession !== null; }

function csrfCookieToken(): string | null {
  if (typeof document === "undefined") return null;
  const matches = document.cookie.split(";").map((part) => part.trim()).filter((part) => part.startsWith("elrazi_csrf="));
  if (matches.length !== 1) return null;
  return matches[0].slice("elrazi_csrf=".length) || null;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (init.body !== undefined) headers.set("Content-Type", "application/json");
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  const method = (init.method ?? "GET").toUpperCase();
  if (!["GET", "HEAD", "OPTIONS"].includes(method) && path !== "/v1/auth/login") {
    const csrf = csrfCookieToken();
    if (csrf) headers.set("X-CSRF-Token", csrf);
  }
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

export const authApi = {
  login: async (input: { identifier: string; password: string; totpCode?: string; recoveryCode?: string }) => {
    const session = await request<AuthSession>("/v1/auth/login", { method: "POST", body: JSON.stringify(input) });
    setApiSession(session);
    return session;
  },
  session: async () => {
    const session = await request<AuthSession>("/v1/auth/session");
    setApiSession(session);
    return session;
  },
  logout: async () => {
    await request<{ signedOut: boolean }>("/v1/auth/logout", { method: "POST", body: "{}" });
    clearApiAccessToken();
  },
  startMfaEnrollment: () => request<{ challengeToken: string; secret: string; provisioningUri: string; expiresAt: string }>("/v1/auth/mfa/enroll/start", { method: "POST", body: "{}" }),
  verifyMfaEnrollment: (challengeToken: string, code: string) => request<{ enrolled: boolean; recoveryCodes: string[] }>("/v1/auth/mfa/enroll/verify", { method: "POST", body: JSON.stringify({ challengeToken, code }) }),
  changePassword: async (currentPassword: string, newPassword: string) => {
    const result = await request<{ changed: boolean; mustChangePassword: boolean }>("/v1/auth/password", { method: "POST", body: JSON.stringify({ currentPassword, newPassword }) });
    if (currentSession) currentSession = { ...currentSession, mustChangePassword: result.mustChangePassword };
    return result;
  }
};
export const studentApi = {
  academicProfile: () => request<AcademicProfile>("/v1/me/academic-profile"),
  examinations: () => request<AvailableExamination[]>("/v1/me/examinations"),
  results: () => request<PublishedStudentResult[]>("/v1/me/results"),
  startOrResumeAttempt: (examinationId: string) =>
    request<StartedAttempt>(`/v1/examinations/${encodeURIComponent(examinationId)}/attempts`, {
      method: "POST",
      body: "{}"
    }),
  saveAttemptAnswer: (
    attemptId: string,
    questionId: string,
    answer: { selectedOptionKey?: string | null; flagged?: boolean },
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

export type PublishedStudentResult = {
  attemptId: string; attemptNumber: number; score: number; grade: string;
  submittedAt: string | null; gradedAt: string | null; examinationId: string;
  examinationTitle: string; courseCode: string; courseName: string;
  academicYear: string; semesterName: string; publishedAt: string;
};

export type AdminCourseOffering = { course_offering_id: string; course_id: string; course_code: string; course_name_ar: string; course_name_en: string; academic_year_level: number | null; semester_code: string; semester_name: string; academic_year: string; cohort_code: string; cohort_name: string; department_name_ar: string; department_name_en: string; college_name_ar: string; college_name_en: string };

export type AdminStudentRecord = { studentId: string; studentNumber: string; academicStatus: string; academicYearLevel: number | null; cohortCode: string | null; cohortName: string | null; programmeName: string | null; departmentName: string | null; collegeName: string | null };

export type AdminStudentDetail = AdminStudentRecord & {
  cohortId: string | null;
  programmeDurationYears: number | null;
  canManage: boolean;
  admittedOn: string | null;
  registrationMethod: string;
  identityStatus: string;
  registrations: Array<{ courseCode: string; courseName: string; academicYearLevel: number | null; semesterName: string; academicYear: string; status: string; registeredAt: string }>;
  events: Array<{ eventType: string; effectiveOn: string; previousYearLevel: number | null; newYearLevel: number | null; previousStatus: string | null; newStatus: string | null; reasonCode: string | null; reason: string | null; recordedAt: string }>;
};

export type IdentityReviewCase = { caseId: string; studentNumber: string | null; status: "PENDING" | "IN_REVIEW" | "NEEDS_RESUBMISSION"; submittedAt: string };

export type AuditEvent = {
  id: string; eventCode: string; outcome: "SUCCESS" | "DENIED" | "FAILURE";
  requestId: string | null; createdAt: string; actorDisplayName: string | null; targetDisplayName: string | null;
};
export type AdminStaffRoleCatalogEntry = { roleCode: string; name: string; description: string | null; permissions: string[] };
export type AdminStaffDetail = AdminStaffRecord & {
  hasIdentityAccount: boolean;
  assignments: Array<{ assignmentId: string; roleCode: string; collegeId: string | null; departmentId: string | null; permissions: string[] }>;
};
export type AdminStaffRecord = {
  staffId: string;
  displayName: string | null;
  email: string | null;
  isActive: boolean;
  accountStatus: "ACTIVE" | "INVITED" | "LOCKED" | "DISABLED";
  mfaEnabled: boolean;
  roles: string[];
};
export const adminApi = {
  listAuditEvents: (input: { eventCode?: string; outcome?: string; offset?: number } = {}) => {
    const params = new URLSearchParams({ limit: "25", offset: String(Math.max(0, input.offset ?? 0)) });
    if (input.eventCode?.trim()) params.set("eventCode", input.eventCode.trim());
    if (input.outcome) params.set("outcome", input.outcome);
    return request<{ items: AuditEvent[]; limit: number; offset: number; hasMore: boolean }>(`/v1/admin/audit-events?${params.toString()}`);
  },
  getStaff: (staffId: string) => request<AdminStaffDetail>(`/v1/admin/staff/${encodeURIComponent(staffId)}`),
  listAssignableStaffRoles: () => request<AdminStaffRoleCatalogEntry[]>("/v1/admin/staff/roles"),
  inviteStaffAccount: (staffId: string, input: { loginIdentifier: string }) =>
    request<{ staffId: string; accountId: string; loginIdentifier: string; status: string; temporaryPassword: string; passwordChangeRequired: true; mfaEnrollmentRequired: true; note: string }>(
      `/v1/admin/staff/${encodeURIComponent(staffId)}/invite`,
      { method: "POST", body: JSON.stringify(input) }
    ),
  updateStaffAccountAccess: (staffId: string, action: "ENABLE" | "DISABLE") =>
    request<{ staffId: string; accountId: string; status: "ACTIVE" | "DISABLED"; sessionsRevoked: number }>(
      `/v1/admin/staff/${encodeURIComponent(staffId)}/access`,
      { method: "POST", body: JSON.stringify({ action }) }
    ),
  assignStaffRole: (staffId: string, input: { roleCode: string; collegeId: string | null; departmentId: string | null }) =>
    request<{ assignmentId: string; roleCode: string; collegeId: string | null; departmentId: string | null }>(
      `/v1/admin/staff/${encodeURIComponent(staffId)}/roles`,
      { method: "POST", body: JSON.stringify(input) }
    ),
  revokeStaffRole: (staffId: string, assignmentId: string) =>
    request<{ assignmentId: string; roleCode: string; revoked: boolean }>(
      `/v1/admin/staff/${encodeURIComponent(staffId)}/roles/${encodeURIComponent(assignmentId)}`,
      { method: "DELETE" }
    ),
  listStaff: (input: { search?: string; status?: string; offset?: number } = {}) => {
    const params = new URLSearchParams({ limit: "25", offset: String(Math.max(0, input.offset ?? 0)) });
    if (input.search?.trim()) params.set("search", input.search.trim());
    if (input.status) params.set("status", input.status);
    return request<{ items: AdminStaffRecord[]; limit: number; offset: number; hasMore: boolean }>(`/v1/admin/staff?${params.toString()}`);
  },
  getStudent: (studentId: string) => request<AdminStudentDetail>(`/v1/admin/students/${encodeURIComponent(studentId)}`),
  recordStudentLifecycle: (studentId: string, event: { eventType: string; effectiveOn: string; reasonCode: string; reason: string; targetCohortId?: string }) =>
    request<{ id: string; event_type: string; academicStatus: string; academicYearLevel: number | null }>(
      "/v1/admin/students/" + encodeURIComponent(studentId) + "/lifecycle",
      { method: "POST", body: JSON.stringify(event) }
    ),
  listStudents: (input: { search?: string; status?: string; page?: number } = {}) => {
    const params = new URLSearchParams({ limit: "25", offset: String(Math.max(0, input.page ?? 0) * 25) });
    if (input.search?.trim()) params.set("search", input.search.trim());
    if (input.status) params.set("status", input.status);
    return request<{ items: AdminStudentRecord[]; limit: number; offset: number; hasMore: boolean }>(`/v1/admin/students?${params.toString()}`);
  },
  listIdentityCases: (page = 0) => request<{ items: IdentityReviewCase[]; limit: number; offset: number; hasMore: boolean }>(`/v1/admin/identity-cases?limit=25&offset=${Math.max(0, page) * 25}`),
  listCourseOfferings: () => request<AdminCourseOffering[]>("/v1/admin/course-offerings"),
  listExaminations: (courseOfferingId: string) => request<Array<{ id: string; title: string; status: string; opens_at: string | null; closes_at: string | null; duration_seconds: number; question_count: number; max_attempts: number; selection_mode: string; created_at: string; course_name: string }>>(`/v1/admin/course-offerings/${encodeURIComponent(courseOfferingId)}/examinations`),
  listQuestions: (courseId: string, page = 0) =>
    request<{ total: number; items: Array<{ id: string; course_id: string; question_text: string; options: Array<{ key: string; text: string }>; correct_option_key: string; explanation: string | null; source_reference: string; status: string; created_at: string; updated_at: string }> }>(`/v1/admin/courses/${encodeURIComponent(courseId)}/questions?limit=50&offset=${Math.max(0, page) * 50}`),
  createQuestion: (courseId: string, draft: unknown) =>
    request<{ question: { id: string; course_id: string; question_text: string; options: Array<{ key: string; text: string }>; source_reference: string; status: string; created_at: string }; possibleDuplicates: Array<{ id: string; course_id: string }> }>(`/v1/admin/courses/${encodeURIComponent(courseId)}/questions`, { method: "POST", body: JSON.stringify(draft) }),
  bulkImportQuestions: (courseId: string, input: { sourceFilename: string; drafts: unknown[] }) =>
    request<{ batchId: string; sourceFilename: string; totalRows: number; importedRows: number; status: string }>(
      `/v1/admin/courses/${encodeURIComponent(courseId)}/questions/bulk-import`,
      { method: "POST", body: JSON.stringify(input) }
    ),
  updateQuestion: (questionId: string, draft: unknown, reason?: string) =>
    request(`/v1/admin/questions/${encodeURIComponent(questionId)}`, { method: "PUT", body: JSON.stringify({ ...(draft as object), reason }) }),
  retireQuestion: (questionId: string, reason: string) =>
    request(`/v1/admin/questions/${encodeURIComponent(questionId)}/retire`, { method: "POST", body: JSON.stringify({ reason }) }),
  submitQuestion: (questionId: string) =>
    request(`/v1/admin/questions/${encodeURIComponent(questionId)}/submit`, { method: "POST", body: "{}" }),
  approveQuestion: (questionId: string) =>
    request(`/v1/admin/questions/${encodeURIComponent(questionId)}/approve`, { method: "POST", body: "{}" }),
  createExamination: (draft: unknown) =>
    request<{ id: string }>("/v1/admin/examinations", { method: "POST", body: JSON.stringify(draft) }),
  activateExamination: (examId: string) =>
    request(`/v1/admin/examinations/${encodeURIComponent(examId)}/activate`, { method: "POST", body: "{}" }),
  closeExamination: (examId: string) =>
    request("/v1/admin/examinations/" + encodeURIComponent(examId) + "/close", { method: "POST", body: "{}" }),
  gradePendingAttempts: (examId: string) =>
    request<{ graded: number; remaining: number }>("/v1/admin/examinations/" + encodeURIComponent(examId) + "/grade-pending", { method: "POST", body: "{}" }),
  publishExaminationResults: (examId: string) =>
    request<{ id: string; examinationId: string; publishedAt: string; alreadyPublished: boolean }>("/v1/admin/examinations/" + encodeURIComponent(examId) + "/publish-results", { method: "POST", body: "{}" }),
  examinationResults: (examId: string) =>
    request<{ examination: { id: string; title: string; status: string }; readiness: { inProgress: number; awaitingGrading: number; graded: number }; publication: { isPublished: boolean; publishedAt: string | null; publishedBy: string | null }; results: Array<{ attempt_id: string; student_number: string; attempt_number: number; status: string; score: number; grade: string; submitted_at: string | null; graded_at: string | null }> }>(`/v1/admin/examinations/${encodeURIComponent(examId)}/results`),
  decideIdentityCase: (caseId: string, decision: { expectedStatus: string; nextStatus: string; studentId?: string; reason?: string }) =>
    request(`/v1/admin/identity-cases/${encodeURIComponent(caseId)}/decision`, { method: "POST", body: JSON.stringify(decision) })
};
