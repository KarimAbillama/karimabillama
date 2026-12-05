import { useEffect, useState, type FormEvent } from "react";
import { NavLink, Navigate, Route, Routes, useNavigate } from "react-router-dom";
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
import { ContractPage } from "./pages/Contract";
import { BoqPage } from "./pages/Boq";
import { ProgrammePage } from "./pages/Programme";

/** Owners and managers who look across all projects start on the overview. */
const OVERVIEW_FIRST = ["director", "operations_manager", "management_viewer"];

const PROJECT_KEY = "edge.projectId";

export function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [ref, setRef] = useState<Reference | null>(null);
  const [projectId, setProjectIdState] = useState<string | null>(() => {
    try { return localStorage.getItem(PROJECT_KEY); } catch { return null; }
  });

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
    try { if (id) localStorage.setItem(PROJECT_KEY, id); else localStorage.removeItem(PROJECT_KEY); } catch { /* storage unavailable */ }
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
      <Shell onLogout={() => { setMe(null); setRef(null); }}>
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

function Shell({ children, onLogout }: { children: React.ReactNode; onLogout: () => void }) {
  const { me, ref, projectId, setProjectId, can } = useApp();
  const [menuOpen, setMenuOpen] = useState(false);
  const navigate = useNavigate();
  const overviewFirst = me.roles.some((r) => OVERVIEW_FIRST.includes(r));
  // [path, label, visible, group heading shown before it]
  const links: [string, string, boolean, string?][] = [
    ["/", overviewFirst ? "All projects" : "My day", true],
    [overviewFirst ? "/today" : "/overview", overviewFirst ? "My day" : "All projects", overviewFirst || can("report.view")],
    ["/approvals", "Approvals", can("mr.approve") || can("po.approve")],
    ["/coordination", "Coordination board", can("project.view"), "Coordination"],
    ["/queries", "Site queries", can("project.view")],
    ["/drawings/current", "Current drawings", can("project.view")],
    ["/meetings", "Meetings", can("project.view")],
    ["/actions", "Actions", can("project.view")],
    ["/programme", "Programme & progress", can("project.view"), "Project control"],
    ["/site-reports", "Daily site reports", can("project.view")],
    ["/rfis", "RFIs", can("rfi.view")],
    ["/submittals", "Submittals & mock-ups", can("submittal.view")],
    ["/drawings", "Drawing register", can("project.view")],
    ["/contract", "Contract", can("contract.view"), "Commercial"],
    ["/boq", "BOQ & measurement", can("project.view") && (can("contract.view") || can("site.progress"))],
    ["/material-requests", "Material requests", can("mr.view"), "Materials"],
    ["/purchase-orders", "Purchase orders", can("po.view")],
    ["/stock", "Stock", can("stock.view")],
    ["/transfers", "Transfers", can("stock.view")],
    ["/report", "Materials report", can("report.view")],
    ["/admin/users", "Users", can("admin.users"), "Admin"],
    ["/admin/audit", "Audit trail", can("audit.view")],
  ];
  let lastGroup: string | undefined;
  return (
    <div className="shell">
      <header className="topbar">
        <button className="menu-btn" aria-label="Menu" onClick={() => setMenuOpen((o) => !o)}>☰</button>
        <div className="brand">EDGE <span>SCM</span></div>
        <select className="project-select" aria-label="Project" value={projectId ?? ""} onChange={(e) => setProjectId(e.target.value || null)}>
          <option value="">All my projects</option>
          {ref.projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
        </select>
        <div className="user">
          <NavLink className="user-name" to="/account" title="My account">{me.fullName}</NavLink>
          <button className="btn secondary small" onClick={async () => { await post("/api/auth/logout"); onLogout(); navigate("/"); }}>Sign out</button>
        </div>
      </header>
      <div className="layout">
        <nav className={`sidenav ${menuOpen ? "open" : ""}`} onClick={() => setMenuOpen(false)}>
          {links.filter((l) => l[2]).map(([to, label, , group]) => {
            const heading = group && group !== lastGroup ? <div className="nav-group">{group}</div> : null;
            if (group) lastGroup = group;
            return <span key={to} className="nav-item">{heading}<NavLink to={to} end={to === "/"}>{label}</NavLink></span>;
          })}
          <div className="nav-foot muted">Roles: {me.roles.join(", ").replace(/_/g, " ")}</div>
        </nav>
        <main>{children}</main>
      </div>
    </div>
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
        <div className="brand big">EDGE <span>SCM</span></div>
        {!challenge ? (<>
          <p className="muted">Construction operations — sign in</p>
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
