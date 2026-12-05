import { useState, type FormEvent } from "react";
import { ApiError, authApi } from "../lib/api";
import { Logo } from "../preview/PreviewPrimitives";
import "./AuthenticationPages.css";

export default function PasswordChangePage({ onComplete }: { onComplete: () => void }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (newPassword !== confirmPassword) { setError("The new passwords do not match."); return; }
    if (newPassword.length < 12) { setError("The new password must contain at least 12 characters."); return; }
    setBusy(true);
    try {
      await authApi.changePassword(currentPassword, newPassword);
      onComplete();
    } catch (cause) {
      const code = cause instanceof ApiError ? cause.code : "PASSWORD_CHANGE_FAILED";
      setError(code === "INVALID_CREDENTIALS" ? "The current password is incorrect." :
        code === "PASSWORD_POLICY_VIOLATION" ? "The new password does not meet the university password policy." :
        "The password could not be changed. Please try again.");
    } finally { setBusy(false); }
  }

  return <main className="auth-site">
    <section className="auth-brand-panel"><Logo/><div className="auth-brand-copy"><span>ACCOUNT SECURITY</span><h1>Protect your university account</h1><p>Your first sign-in requires you to replace the temporary password before accessing examination services.</p></div><div className="auth-brand-foot">ELRAZI E-EXAM · ACCOUNT PROTECTION</div></section>
    <section className="auth-form-panel">
      <form className="auth-card" onSubmit={submit}>
        <span className="auth-eyebrow">REQUIRED SECURITY STEP</span>
        <h2>Change your password</h2>
        <p className="auth-intro">Choose a new password with at least 12 characters.</p>
        {error && <div className="auth-error" role="alert">{error}</div>}
        <label>Temporary password<input type="password" autoComplete="current-password" value={currentPassword} onChange={event=>setCurrentPassword(event.target.value)} required/></label>
        <label>New password<input type="password" autoComplete="new-password" value={newPassword} onChange={event=>setNewPassword(event.target.value)} minLength={12} required/></label>
        <label>Confirm new password<input type="password" autoComplete="new-password" value={confirmPassword} onChange={event=>setConfirmPassword(event.target.value)} minLength={12} required/></label>
        <button className="auth-submit" type="submit" disabled={busy}>{busy ? "Updating password…" : "Update password"}</button>
      </form>
    </section>
  </main>;
}
