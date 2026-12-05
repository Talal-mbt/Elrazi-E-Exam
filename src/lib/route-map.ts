export type AppSurface = "student" | "admin" | "exam";
export type AdminSection =
  | "Overview" | "Students" | "Academic Structure" | "Identity Review"
  | "Question Bank" | "Examinations" | "Results Review" | "Staff & Roles"
  | "Audit Log" | "Settings";

const adminSlugs: Record<AdminSection, string> = {
  Overview: "dashboard",
  Students: "students",
  "Academic Structure": "academic-structure",
  "Identity Review": "identity-review",
  "Question Bank": "question-bank",
  Examinations: "examinations",
  "Results Review": "results",
  "Staff & Roles": "staff",
  "Audit Log": "audit",
  Settings: "settings"
};

const studentSlugs = ["dashboard", "examinations", "notifications"] as const;
export type StudentPage = typeof studentSlugs[number];

export function resolveAppRoute(hash: string, search = ""): {
  surface: AppSurface;
  adminSection: AdminSection;
  studentPage: StudentPage;
} {
  const path = hash.startsWith("#/") ? hash.slice(1).split("?")[0] : "";
  const adminEntry = Object.entries(adminSlugs).find(([, slug]) => path === `/admin/${slug}`);
  if (adminEntry) return { surface: "admin", adminSection: adminEntry[0] as AdminSection, studentPage: "dashboard" };
  if (path === "/admin") return { surface: "admin", adminSection: "Overview", studentPage: "dashboard" };
  if (path === "/exam/preview" || path.startsWith("/exam/")) {
    return { surface: "exam", adminSection: "Overview", studentPage: "dashboard" };
  }
  if (path.startsWith("/student/")) {
    const requested = path.slice("/student/".length) as StudentPage;
    return { surface: "student", adminSection: "Overview", studentPage: studentSlugs.includes(requested) ? requested : "dashboard" };
  }

  // Backward compatibility for the old query-string preview links.
  const query = new URLSearchParams(search);
  const legacyView = query.get("view");
  const legacySection = query.get("section") as AdminSection | null;
  return {
    surface: legacyView === "admin" ? "admin" : legacyView === "exam" ? "exam" : "student",
    adminSection: legacySection && legacySection in adminSlugs ? legacySection : "Overview",
    studentPage: "dashboard"
  };
}

export function appRouteHash(surface: AppSurface, section?: AdminSection, studentPage: StudentPage = "dashboard"): string {
  if (surface === "exam") return "#/exam/preview";
  if (surface === "student") return `#/student/${studentSlugs.includes(studentPage) ? studentPage : "dashboard"}`;
  return `#/admin/${adminSlugs[section ?? "Overview"]}`;
}
