import { describe, expect, it } from "vitest";
import { appRouteHash, resolveAppRoute } from "./route-map";

describe("application route map", () => {
  it("resolves every administrative module to its own deep link", () => {
    for (const section of ["Overview", "Students", "Academic Structure", "Identity Review", "Question Bank", "Examinations", "Results Review", "Staff & Roles", "Audit Log", "Settings"] as const) {
      const hash = appRouteHash("admin", section);
      expect(resolveAppRoute(hash, "").adminSection).toBe(section);
    }
  });

  it("keeps student pages and the examination workspace separate", () => {
    expect(resolveAppRoute("#/student/examinations").studentPage).toBe("examinations");
    expect(resolveAppRoute("#/student/notifications").studentPage).toBe("notifications");
    expect(resolveAppRoute("#/exam/preview").surface).toBe("exam");
  });

  it("supports legacy preview query links during migration", () => {
    expect(resolveAppRoute("", "?view=admin&section=Question%20Bank").adminSection).toBe("Question Bank");
    expect(resolveAppRoute("", "?view=exam").surface).toBe("exam");
  });
});
