import type { ReactNode } from "react";

export function Logo({ compact = false }: { compact?: boolean }) {
  return <div className={compact ? "brand-lockup compact" : "brand-lockup"}><img src="/assets/elrazi-logo.webp" alt="Elrazi University crest" /><div><strong>جامعة الرازي</strong><span>ELRAZI UNIVERSITY</span></div></div>;
}
export function PreviewNotice() {
  return <div className="demo-strip"><span>DEMO ENVIRONMENT</span> Sample data only · Not connected to official student records</div>;
}
export function Status({ children }: { children: ReactNode }) {
  const value = String(children);
  return <span className={"status-pill " + value.toLowerCase().replaceAll(" ", "-")}>{children}</span>;
}
