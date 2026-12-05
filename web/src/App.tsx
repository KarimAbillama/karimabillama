import { useEffect, useState, type FormEvent } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { get, post, ApiError } from "./api";
import type { Me, Reference } from "./types";
import { AppContext, ErrorBox, Loading, useApp } from "./ui";
import { Home } from "./pages/Home";
import { MrList, MrDetail, MrForm } from "./pages/MaterialRequests";
import { PoList, PoDetail, PoForm } from "./pages/PurchaseOrders";
import { StockPage, StockCard, IssueForm } from "./pages/Stock";
import { TransferList, TransferForm, TransferDetail } from "./pages/Transfers";
import { ProjectReport } from "./pages/Report";
import { ApprovalsInbox } from "./pages/Approvals";
import { AdminUsers, AuditLog } from "./pages/Admin";
import { Overview } from "./pages/Overview";
import { SubmittalDetail, SubmittalForm, SubmittalList } from "./pages/Submittals";
import { SiteReportDetail, SiteReportForm, SiteReportList } from "./pages/SiteReports";
import { RfiDetail, RfiForm, RfiList } from "./pages/Rfis";
import { DrawingDetail, DrawingForm, DrawingList } from "./pages/Drawings";
import { AccountPage, ChangePassword, TwoFactorSetup } from "./pages/Account";
import { CoordinationBoard } from "./pages/Coordination";
import { QueryDetail, QueryForm, QueryList } from "./pages/Queries";
import { ActionDetail, ActionList, ActionNew, MeetingDetail, MeetingForm, MeetingList } from "./pages/Meetings";
import { CurrentDrawings } from "./pages/Drawings";
import { ProjectWorkspace, ProjectsPage } from "./pages/Projects";
import { Shell } from "./shell";
import { ContractPage } from "./pages/Contract";
import { BoqPage } from "./pages/Boq";
import { ProgrammePage } from "./pages/Programme";

/** Owners and managers who look across all projects start on the overview. */
const OVERVIEW_FIRST = ["director", "operations_manager", "management_viewer"];

const PROJECT_KEY = "edge.projectId";

export function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [ref, setRef] = useState<Reference | null>(null);
  // Outside a project workspace, lists show all the person's projects (the workspace sets its own project).
  const [projectId, setProjectIdState] = useState<string | null>(null);

  useEffect(() => {
    get<Me>("/api/auth/me").then(setMe).catch(() => setMe(null));
    const onUnauth = () => setMe(null);
    window.addEventListener("edge:unauthenticated", onUnauth);
    return () => window.removeEventListener("edge:unauthenticated", onUnauth);
  }, []);

  useEffect(() => {
    if (!me || me.mustChangePassword || me.twoFactorSetupRequired) return;
    get<Reference>("/api/reference").then((r) => {
      setRef(r);
      // drop a remembered project the user can no longer see
      if (projectId && !r.projects.some((p) => p.id === projectId)) setProjectId(null);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);

  const setProjectId = (id: string | null) => {
    setProjectIdState(id);
    void PROJECT_KEY;
  };

  if (me === undefined) return <Loading />;
  if (me === null) return <Login onLogin={setMe} />;
  if (me.mustChangePassword) {
    return (
      <div className="forced">
        <ChangePassword forced onDone={() => get<Me>("/api/auth/me").then(setMe)} />
        <div className="page"><button className="linklike" onClick={async () => { await post("/api/auth/logout"); setMe(null); }}>Sign out</button></div>
      </div>
    );
  }
  if (me.twoFactorSetupRequired) {
    return (
      <div className="forced"><div className="page">
        <h1>Two-step sign-in</h1>
        <TwoFactorSetup forced onDone={() => get<Me>("/api/auth/me").then(setMe)} />
        <button className="linklike" onClick={async () => { await post("/api/auth/logout"); setMe(null); }}>Sign out</button>
      </div></div>
    );
  }
  if (!ref) return <Loading what="Loading reference data" />;

  const ctx = { me, ref, projectId, setProjectId, can: (p: string) => me.permissions.includes(p) };
  return (
    <AppContext.Provider value={ctx}>
      <Shell overviewFirst={me.roles.some((r) => OVERVIEW_FIRST.includes(r))} onLogout={() => { setMe(null); setRef(null); }}>
        <Routes>
          <Route path="/" element={me.roles.some((r) => OVERVIEW_FIRST.includes(r)) ? <Overview /> : <Home />} />
          <Route path="/today" element={<Home />} />
          <Route path="/overview" element={<Overview />} />
          <Route path="/submittals" element={<SubmittalList />} />
          <Route path="/submittals/new" element={<SubmittalForm />} />
          <Route path="/submittals/:id" element={<SubmittalDetail />} />
          <Route path="/submittals/:id/edit" element={<SubmittalForm />} />
          <Route path="/rfis" element={<RfiList />} />
          <Route path="/rfis/new" element={<RfiForm />} />
          <Route path="/rfis/:id" element={<RfiDetail />} />
          <Route path="/rfis/:id/edit" element={<RfiForm />} />
          <Route path="/drawings" element={<DrawingList />} />
          <Route path="/drawings/new" element={<DrawingForm />} />
          <Route path="/drawings/:id" element={<DrawingDetail />} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/p/:projectId" element={<ProjectWorkspace />} />
          <Route path="/p/:projectId/:tab" element={<ProjectWorkspace />} />
          <Route path="/p/:projectId/:tab/:sub" element={<ProjectWorkspace />} />
          <Route path="/coordination" element={<CoordinationBoard />} />
          <Route path="/queries" element={<QueryList />} />
          <Route path="/queries/new" element={<QueryForm />} />
          <Route path="/queries/:id" element={<QueryDetail />} />
          <Route path="/meetings" element={<MeetingList />} />
          <Route path="/meetings/new" element={<MeetingForm />} />
          <Route path="/meetings/:id" element={<MeetingDetail />} />
          <Route path="/meetings/:id/edit" element={<MeetingForm />} />
          <Route path="/actions" element={<ActionList />} />
          <Route path="/actions/new" element={<ActionNew />} />
          <Route path="/actions/:id" element={<ActionDetail />} />
          <Route path="/drawings/current" element={<CurrentDrawings />} />
          <Route path="/programme" element={<ProgrammePage />} />
          <Route path="/boq" element={<BoqPage />} />
          <Route path="/contract" element={<ContractPage />} />
          <Route path="/site-reports" element={<SiteReportList />} />
          <Route path="/site-reports/new" element={<SiteReportForm />} />
          <Route path="/site-reports/:id" element={<SiteReportDetail />} />
          <Route path="/site-reports/:id/edit" element={<SiteReportForm />} />
          <Route path="/material-requests" element={<MrList />} />
          <Route path="/material-requests/new" element={<MrForm />} />
          <Route path="/material-requests/:id" element={<MrDetail />} />
          <Route path="/material-requests/:id/edit" element={<MrForm />} />
          <Route path="/purchase-orders" element={<PoList />} />
          <Route path="/purchase-orders/new" element={<PoForm />} />
          <Route path="/purchase-orders/:id" element={<PoDetail />} />
          <Route path="/purchase-orders/:id/edit" element={<PoForm />} />
          <Route path="/stock" element={<StockPage />} />
          <Route path="/stock/card/:itemId" element={<StockCard />} />
          <Route path="/issues/new" element={<IssueForm />} />
          <Route path="/transfers" element={<TransferList />} />
          <Route path="/transfers/new" element={<TransferForm />} />
          <Route path="/transfers/:id" element={<TransferDetail />} />
          <Route path="/report" element={<ProjectReport />} />
          <Route path="/approvals" element={<ApprovalsInbox />} />
          <Route path="/admin/users" element={<AdminUsers />} />
          <Route path="/admin/audit" element={<AuditLog />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Shell>
    </AppContext.Provider>
  );
}

function Login({ onLogin }: { onLogin: (m: Me) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      if (challenge) { onLogin(await post<Me>("/api/auth/login/verify", { challenge, code })); return; }
      const r = await post<Me & { twoFactorRequired?: boolean; challenge?: string }>("/api/auth/login", { email, password });
      if (r.twoFactorRequired && r.challenge) { setChallenge(r.challenge); setPassword(""); } else onLogin(r);
    } catch (x) {
      setErr(x as ApiError);
      if ((x as ApiError).code === "CHALLENGE_EXPIRED") { setChallenge(null); setCode(""); }
    } finally { setBusy(false); }
  };
  return (
    <div className="login">
      <form onSubmit={submit} className="card">
        <div className="login-brand"><span className="logo-mark big-mark">E</span><div><div className="brand big">EDGE <span>SCM</span></div><div className="muted small">Design · site · office, in one place</div></div></div>
        {!challenge ? (<>
          <h1 className="login-h">Sign in</h1>
          <label className="field"><span>Email</span><input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
          <label className="field"><span>Password</span><input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        </>) : (<>
          <p className="muted">Enter the 6-digit code from the authenticator app on your phone (or one of your recovery codes).</p>
          <label className="field"><span>Code</span><input autoFocus inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.trim())} required /></label>
        </>)}
        <ErrorBox error={err} />
        <button className="btn primary" disabled={busy}>{busy ? "Signing in…" : challenge ? "Confirm" : "Sign in"}</button>
        {challenge && <button type="button" className="linklike" onClick={() => { setChallenge(null); setCode(""); }}>Use a different account</button>}
      </form>
    </div>
  );
}
