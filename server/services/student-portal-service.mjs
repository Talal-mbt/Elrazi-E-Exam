export function createStudentPortalService({ academicRepository }) {
  if (!academicRepository) throw new TypeError("academicRepository is required.");
  const requireStudent = (principal) => {
    if (principal?.type !== "STUDENT" || !principal.studentId) {
      throw Object.assign(new Error("STUDENT_AUTHENTICATION_REQUIRED"), { code: "STUDENT_AUTHENTICATION_REQUIRED" });
    }
    return principal.studentId;
  };
  return {
    async profile({ principal }) {
      const studentId = requireStudent(principal);
      const profile = await academicRepository.getStudentAcademicProfile({ studentId });
      if (!profile) throw Object.assign(new Error("STUDENT_NOT_FOUND"), { code: "STUDENT_NOT_FOUND" });
      return profile;
    },
    async examinations({ principal, now }) {
      const studentId = requireStudent(principal);
      return academicRepository.listAvailableExaminations({ studentId, now });
    }
  };
}
