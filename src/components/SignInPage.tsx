import { useState, type FormEvent } from "react";
import { ApiError, authApi, type AuthSession } from "../lib/api";
import { Logo } from "../preview/PreviewPrimitives";
import "./AuthenticationPages.css";

export default function SignInPage({ onAuthenticated }: { onAuthenticated: (session: AuthSession) => void }) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [showRecovery, setShowRecovery] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const session = await authApi.login({
        identifier,
        password,
        ...(totpCode ? { totpCode } : {}),
        ...(recoveryCode ? { recoveryCode } : {})
      });
      onAuthenticated(session);
    } catch (cause) {
      const code = cause instanceof ApiError ? cause.code : "SIGN_IN_FAILED";
      const messages: Record<string, string> = {
        INVALID_CREDENTIALS: "The username or password is incorrect, or the account is unavailable.",
        MFA_REQUIRED: "Enter the code from your authenticator app.",
        MFA_INVALID_OR_REPLAYED: "The verification code is invalid, expired or already used.",
        MFA_ENROLLMENT_REQUIRED: "Complete staff authenticator setup before accessing the university workspace.",
        MFA_ENROLLMENT_UNAVAILABLE: "The university MFA setup service is temporarily unavailable. Please contact support.",
        STAFF_MFA_UNAVAILABLE: "Staff secure sign-in is temporarily unavailable because the university MFA security service is not configured.",
        ACCOUNT_INACTIVE_OR_UNLINKED: "This account is not active or is not linked to an approved university record."
      };
      setError(messages[code] ?? "Sign-in could not be completed. Please try again or contact support.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth-site">
    <section className="auth-brand-panel">
      <Logo />
      <div className="auth-brand-copy">
        <span>ELRAZI UNIVERSITY</span>
        <h1>Examination Operations Platform</h1>
        <p>A secure university environment for examination access, academic assessment and authorized examination operations.</p>
      </div>
      <div className="auth-brand-foot">ELRAZI E-EXAM · OFFICIAL ACCESS</div>
    </section>
    <section className="auth-form-panel">
      <form className="auth-card" onSubmit={submit}>
        <span className="auth-eyebrow">UNIVERSITY IDENTITY</span>
        <h2>Sign in to Elrazi</h2>
        <p className="auth-intro">Use the local university account issued or approved by Elrazi University.</p>
        {error && <div className="auth-error" role="alert">{error}</div>}
        <label>University ID or email
          <input autoComplete="username" value={identifier} onChange={event => setIdentifier(event.target.value)} required maxLength={256} />
        </label>
        <label>Password
          <input type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required />
        </label>
        <div className="auth-mfa-divider"><span>Staff verification (if required)</span></div>
        {!showRecovery ? <label>Authenticator code
          <input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={totpCode} onChange={event => setTotpCode(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="6-digit code" />
        </label> : <label>One-time recovery code
          <input autoComplete="off" value={recoveryCode} onChange={event => setRecoveryCode(event.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX-..." />
        </label>}
        <button className="auth-text-button" type="button" onClick={() => { setShowRecovery(value => !value); setTotpCode(""); setRecoveryCode(""); }}>
          {showRecovery ? "Use authenticator code instead" : "Use a recovery code"}
        </button>
        <button className="auth-submit" type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in securely"}</button>
        <p className="auth-footnote">Access is restricted to active, approved university accounts. Student results are not available through the student portal.</p>
      </form>
    </section>
  </main>;
}
