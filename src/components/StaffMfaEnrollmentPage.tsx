import { useEffect, useState, type FormEvent } from "react";
import { ApiError, authApi } from "../lib/api";
import { Logo } from "../preview/PreviewPrimitives";
import "./AuthenticationPages.css";

type EnrollmentSetup = {
  challengeToken: string;
  secret: string;
  provisioningUri: string;
  expiresAt: string;
};

export default function StaffMfaEnrollmentPage({
  onComplete,
  onSignOut
}: {
  onComplete: () => Promise<void> | void;
  onSignOut: () => Promise<void> | void;
}) {
  const [setup, setSetup] = useState<EnrollmentSetup | null>(null);
  const [code, setCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(true);

  async function begin() {
    setStarting(true);
    setError("");
    setSetup(null);
    setCode("");
    try {
      setSetup(await authApi.startMfaEnrollment());
    } catch (cause) {
      const apiCode = cause instanceof ApiError ? cause.code : "MFA_SETUP_FAILED";
      setError(apiCode === "STAFF_MFA_UNAVAILABLE"
        ? "The university encryption service is not available. Contact the system administrator."
        : "A secure enrollment challenge could not be created. Please retry or contact support.");
    } finally {
      setStarting(false);
    }
  }

  useEffect(() => { void begin(); }, []);

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!setup || code.length !== 6) return;
    setBusy(true);
    setError("");
    try {
      const result = await authApi.verifyMfaEnrollment(setup.challengeToken, code);
      if (!result.enrolled || result.recoveryCodes.length < 5) throw new Error("MFA_ENROLLMENT_RESPONSE_INVALID");
      setRecoveryCodes(result.recoveryCodes);
    } catch (cause) {
      const apiCode = cause instanceof ApiError ? cause.code : "MFA_ENROLLMENT_FAILED";
      setError(apiCode === "MFA_INVALID_OR_REPLAYED"
        ? "That code is incorrect or expired. Check your device clock and try the current six-digit code."
        : "Enrollment could not be completed. The challenge may have expired; start a new one.");
    } finally {
      setBusy(false);
    }
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      setError("Copy is unavailable in this browser. Select and copy the text manually.");
    }
  }

  return <main className="auth-site">
    <section className="auth-brand-panel">
      <Logo />
      <div className="auth-brand-copy">
        <span>ELRAZI UNIVERSITY · ACCOUNT SECURITY</span>
        <h1>Secure your staff account</h1>
        <p>Staff access is enabled only after the university authenticator is configured and verified.</p>
      </div>
      <div className="auth-brand-foot">ELRAZI E-EXAM · MULTI-FACTOR AUTHENTICATION</div>
    </section>
    <section className="auth-form-panel">
      <div className="auth-card auth-mfa-card">
        <span className="auth-eyebrow">MANDATORY STAFF SECURITY</span>
        {!recoveryCodes ? <>
          <h2>Set up your authenticator</h2>
          <p className="auth-intro">Use an authenticator app that supports time-based one-time passwords (TOTP).</p>
          {error && <div className="auth-error" role="alert">{error}</div>}
          {starting ? <p className="auth-intro">Preparing a secure, time-limited enrollment challenge…</p> : setup ? <>
            <ol className="mfa-steps">
              <li>Open your authenticator app and choose <b>Add account</b> or <b>Enter setup key manually</b>.</li>
              <li>Use the account label <b>Elrazi University</b> and enter the key below.</li>
              <li>Choose time-based code (TOTP), then enter the current six-digit code here.</li>
            </ol>
            <div className="mfa-secret-block">
              <label htmlFor="mfa-secret">Authenticator setup key</label>
              <code id="mfa-secret">{setup.secret}</code>
              <button type="button" className="auth-text-button" onClick={() => void copy(setup.secret)}>Copy setup key</button>
              <a className="mfa-uri-link" href={setup.provisioningUri}>Open authenticator setup link</a>
            </div>
            <p className="mfa-expiry">This setup challenge expires at {new Date(setup.expiresAt).toLocaleTimeString()}.</p>
            <form onSubmit={verify}>
              <label>Six-digit authenticator code
                <input autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
                  value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="000000" required />
              </label>
              <button className="auth-submit" type="submit" disabled={busy || code.length !== 6}>
                {busy ? "Verifying securely…" : "Verify and enable MFA"}
              </button>
            </form>
          </> : <button className="auth-submit" type="button" onClick={() => void begin()}>Try enrollment again</button>}
        </> : <>
          <h2>Save your recovery codes</h2>
          <p className="auth-intro">MFA is enabled. Each recovery code works once. Save these codes somewhere private and separate from your phone.</p>
          <div className="mfa-recovery-grid">
            {recoveryCodes.map((item, index) => <code key={index}>{item}</code>)}
          </div>
          <button className="auth-secondary" type="button" onClick={() => void copy(recoveryCodes.join("\n"))}>Copy all recovery codes</button>
          <div className="mfa-warning">These codes are shown only once. Elrazi stores only their hashes and cannot display them again.</div>
          <button className="auth-submit" type="button" onClick={() => void onComplete()}>I saved my recovery codes — continue</button>
        </>}
        <button className="auth-text-button mfa-signout" type="button" onClick={() => void onSignOut()}>Sign out</button>
      </div>
    </section>
  </main>;
}
