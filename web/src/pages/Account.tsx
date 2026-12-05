import { useState, type FormEvent } from "react";
import { post, put, type ApiError } from "../api";
import { Card, ErrorBox, Field, Page, useApp } from "../ui";

/** Change my password. Also shown on its own when the account still has a temporary password. */
export function ChangePassword({ forced, onDone }: { forced?: boolean; onDone?: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [err, setErr] = useState<ApiError | Error | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (next !== again) { setErr(new Error("The two new passwords do not match.")); return; }
    setBusy(true);
    try { await post("/api/auth/password", { currentPassword: current, newPassword: next }); setDone(true); setCurrent(""); setNext(""); setAgain(""); onDone?.(); }
    catch (x) { setErr(x as ApiError); } finally { setBusy(false); }
  };
  return (
    <Page title={forced ? "Set your own password" : "My account"} subtitle={forced ? "You signed in with a temporary password. Choose your own before you continue." : undefined}>
      <Card title="Change password">
        <form onSubmit={submit} className="narrow-form">
          <Field label={forced ? "Temporary password" : "Current password"}><input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required /></Field>
          <Field label="New password" hint="At least 10 characters. A short sentence is easier to remember."><input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required /></Field>
          <Field label="New password again"><input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required /></Field>
          <ErrorBox error={err} />
          {done && !forced && <div className="notice ok">Password changed. Your other devices have been signed out.</div>}
          <div className="actions"><button className="btn primary" disabled={busy}>{busy ? "Saving…" : "Change password"}</button></div>
        </form>
      </Card>
    </Page>
  );
}

/** Two-step sign-in: scan the QR code with an authenticator app, confirm a code, keep the recovery codes. */
export function TwoFactorSetup({ forced, onDone }: { forced?: boolean; onDone?: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; qrSvg: string } | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const start = async () => { setErr(null); try { setSetup(await post("/api/auth/2fa/setup")); } catch (e) { setErr(e as ApiError); } };
  const enable = async () => { setErr(null); try { setCodes((await post<{ recoveryCodes: string[] }>("/api/auth/2fa/enable", { code })).recoveryCodes); } catch (e) { setErr(e as ApiError); } };
  return (
    <Card title="Two-step sign-in">
      {forced && !codes && <p>This server is reachable from the internet, so everyone signs in with a password <strong>and</strong> a code from their phone.</p>}
      {codes ? (<>
        <div className="notice ok">Two-step sign-in is on. Keep these recovery codes somewhere safe (each works once if you lose your phone):</div>
        <pre className="recovery">{codes.join("\n")}</pre>
        {onDone && <div className="actions"><button className="btn primary" onClick={onDone}>I have saved them — continue</button></div>}
      </>) : !setup ? (<>
        <p className="small">Install <strong>Microsoft Authenticator</strong> or <strong>Google Authenticator</strong> on your phone first.</p>
        <div className="actions"><button className="btn primary" onClick={start}>Set up two-step sign-in</button></div>
      </>) : (<>
        <ol className="small">
          <li>In the app, add an account and scan this code:</li>
        </ol>
        <div className="qr" dangerouslySetInnerHTML={{ __html: setup.qrSvg }} />
        <p className="muted small">Can't scan? Enter this key by hand: <code>{setup.secret.replace(/(.{4})/g, "$1 ").trim()}</code></p>
        <Field label="Then type the 6-digit code the app shows"><input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} /></Field>
        <div className="actions"><button className="btn primary" disabled={code.length !== 6} onClick={enable}>Turn on</button></div>
      </>)}
      <ErrorBox error={err} />
    </Card>
  );
}

export function AlertSettings({ emailAlerts, phone, onSaved }: { emailAlerts: string; phone: string | null; onSaved: () => void }) {
  const [alerts, setAlerts] = useState(emailAlerts);
  const [tel, setTel] = useState(phone ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const save = async () => { setErr(null); try { await put("/api/auth/preferences", { emailAlerts: alerts, phone: tel || null }); setMsg("Saved."); onSaved(); } catch (e) { setErr(e as ApiError); } };
  return (
    <Card title="Alerts">
      <div className="form-grid">
        <Field label="Email me"><select value={alerts} onChange={(e) => setAlerts(e.target.value)}>
          <option value="instant">When something is assigned to me, plus a morning summary</option>
          <option value="daily">Morning summary only</option>
          <option value="off">No emails</option>
        </select></Field>
        <Field label="Mobile number (for WhatsApp reminders from colleagues)" hint="With country code, e.g. +971 50 123 4567"><input inputMode="tel" value={tel} onChange={(e) => setTel(e.target.value)} /></Field>
      </div>
      <ErrorBox error={err} />{msg && <div className="notice ok">{msg}</div>}
      <div className="actions"><button className="btn primary small" onClick={save}>Save</button></div>
    </Card>
  );
}

export function AccountPage() {
  const { me } = useApp();
  return (
    <>
      <ChangePassword />
      <div className="page">
        {me.twoFactorEnabled ? <Card title="Two-step sign-in"><div className="notice ok">On. You will be asked for a code from your phone when you sign in.</div></Card> : <TwoFactorSetup />}
        <AlertSettings emailAlerts={me.emailAlerts ?? "instant"} phone={me.phone ?? null} onSaved={() => undefined} />
      </div>
    </>
  );
}
