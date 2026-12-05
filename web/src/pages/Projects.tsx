/**
 * Version 3: project-first navigation. "Projects" lists the person's projects as cards; opening one
 * gives a single workspace with tabs, so every module of that project is one click away.
 * Existing screens are reused inside the tabs with the project already chosen.
 */
import { Suspense, useMemo, type ReactNode } from "react";
import { Link, NavLink, Navigate, useNavigate, useParams } from "react-router-dom";
import { useApi } from "../api";
import { AppContext, Empty, Loading, useApp } from "../ui";
import { Avatar } from "../shell";
import { lazyFrom } from "../lazy";
import { LateBadge, ITEM_LABEL, type OpenItem } from "../coord";
import { CoordinationBoard } from "./Coordination";

// Each tab's screens load the first time the tab is opened.
const pDrawings = lazyFrom(() => import("./Drawings"));
const CurrentDrawings = pDrawings("CurrentDrawings");
const DrawingList = pDrawings("DrawingList");
const QueryList = lazyFrom(() => import("./Queries"))("QueryList");
const RfiList = lazyFrom(() => import("./Rfis"))("RfiList");
const SubmittalList = lazyFrom(() => import("./Submittals"))("SubmittalList");
const pMeetings = lazyFrom(() => import("./Meetings"));
const ActionList = pMeetings("ActionList");
const MeetingList = pMeetings("MeetingList");
const ProgrammePage = lazyFrom(() => import("./Programme"))("ProgrammePage");
const SiteReportList = lazyFrom(() => import("./SiteReports"))("SiteReportList");
const MrList = lazyFrom(() => import("./MaterialRequests"))("MrList");
const PoList = lazyFrom(() => import("./PurchaseOrders"))("PoList");
const StockPage = lazyFrom(() => import("./Stock"))("StockPage");
const ContractPage = lazyFrom(() => import("./Contract"))("ContractPage");
const BoqPage = lazyFrom(() => import("./Boq"))("BoqPage");

type Rag = "red" | "amber" | "green" | "none";
interface Row {
  project: { id: string; code: string; name: string; status: string; clientName: string | null; plannedEndDate: string | null };
  overall: Rag;
  programme: { plannedPct: string; actualPct: string; daysAheadBehind: number | null; forecastEndDate: string | null; plannedEndDate: string | null; lateFinish: boolean; asOf: string | null; rag: Rag } | null;
  coordination: { open: number; late: number; worstDaysLate: number; rag: Rag };
  approvals: { withConsultant: number; overdue: number; rag: Rag } | null;
  rfis: { open: number; overdue: number; blocking: number; rag: Rag } | null;
  site: { lastReportDate: string | null; headcount: number; rag: Rag };
  safety: { incidents: number; rag: Rag };
  supply: { lateDeliveries: number; rag: Rag };
  attention: string[];
}
const RAG_TEXT: Record<Rag, string> = { red: "Needs action", amber: "Watch", green: "On track", none: "No data" };
const pct = (v: string | number) => `${Math.round(Number(v))}%`;

export function RagPill({ rag }: { rag: Rag }) {
  return <span className={`pill pill-${rag}`}><i />{RAG_TEXT[rag]}</span>;
}

function useOverviewRows() {
  const { can } = useApp();
  const { data, loading } = useApi<{ projects: Row[] }>(can("report.view") ? "/api/overview" : null);
  return { rows: data?.projects ?? null, loading: loading && can("report.view") };
}

export function ProjectsPage() {
  const { ref } = useApp();
  const { rows, loading } = useOverviewRows();
  if (loading && !rows) return <Loading />;
  const byId = new Map((rows ?? []).map((r) => [r.project.id, r]));
  return (
    <div className="page">
      <div className="page-head"><div><h1>Projects</h1><div className="muted">{ref.projects.length} project{ref.projects.length === 1 ? "" : "s"} you can open</div></div></div>
      {!ref.projects.length ? <Empty>You are not on any project yet. Ask your administrator to add you.</Empty> : (
        <div className="project-grid">
          {ref.projects.map((p) => {
            const r = byId.get(p.id);
            const progress = r?.programme ? Number(r.programme.actualPct) : null;
            return (
              <Link key={p.id} to={`/p/${p.id}`} className="project-tile">
                <div className="pt-head"><span className="tag">{p.code}</span>{r && <RagPill rag={r.overall} />}</div>
                <div className="pt-name">{p.name}</div>
                {r?.project.clientName && <div className="muted small">{r.project.clientName}</div>}
                {progress !== null && (
                  <div className="pt-progress">
                    <div className="bar big"><span style={{ width: `${Math.min(100, progress)}%` }} /><i style={{ left: `${Math.min(100, Number(r!.programme!.plannedPct))}%` }} /></div>
                    <div className="small"><strong>{pct(progress)}</strong> done · plan {pct(r!.programme!.plannedPct)}{r!.programme!.daysAheadBehind !== null && r!.programme!.daysAheadBehind < 0 ? ` · ${-r!.programme!.daysAheadBehind} days behind` : ""}</div>
                  </div>
                )}
                {r && (
                  <div className="pt-stats">
                    <span><b>{r.coordination.open}</b> open</span>
                    <span className={r.coordination.late ? "late" : ""}><b>{r.coordination.late}</b> late</span>
                    <span><b>{r.site.headcount}</b> on site</span>
                  </div>
                )}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface Tab { key: string; label: string; show: boolean; subs?: { key: string; label: string; show: boolean; el: ReactNode }[]; el?: ReactNode }

function useTabs(): Tab[] {
  const { can } = useApp();
  return [
    { key: "overview", label: "Overview", show: true, el: <ProjectOverview /> },
    { key: "drawings", label: "Drawings", show: can("project.view"), subs: [
      { key: "current", label: "Current set", show: true, el: <CurrentDrawings /> },
      { key: "register", label: "Register", show: true, el: <DrawingList /> },
    ] },
    { key: "queries", label: "Queries & RFIs", show: can("project.view"), subs: [
      { key: "site", label: "Site queries", show: true, el: <QueryList /> },
      { key: "rfis", label: "RFIs", show: can("rfi.view"), el: <RfiList /> },
    ] },
    { key: "submittals", label: "Submittals", show: can("submittal.view"), el: <SubmittalList /> },
    { key: "meetings", label: "Meetings", show: can("project.view"), subs: [
      { key: "actions", label: "Actions", show: true, el: <ActionList /> },
      { key: "minutes", label: "Minutes", show: true, el: <MeetingList /> },
    ] },
    { key: "programme", label: "Programme", show: can("project.view"), el: <ProgrammePage /> },
    { key: "site", label: "Site diary", show: can("project.view"), el: <SiteReportList /> },
    { key: "materials", label: "Materials", show: can("mr.view") || can("po.view") || can("stock.view"), subs: [
      { key: "requests", label: "Requests", show: can("mr.view"), el: <MrList /> },
      { key: "orders", label: "Orders", show: can("po.view"), el: <PoList /> },
      { key: "stock", label: "Stock", show: can("stock.view"), el: <StockPage /> },
    ] },
    { key: "money", label: "Money", show: can("contract.view") || can("site.progress"), subs: [
      { key: "contract", label: "Contract & budget", show: can("contract.view"), el: <ContractPage /> },
      { key: "boq", label: "BOQ & measurement", show: can("contract.view") || can("site.progress"), el: <BoqPage /> },
    ] },
  ].map((t) => ({ ...t, subs: t.subs?.filter((s) => s.show) })).filter((t) => t.show && (!t.subs || t.subs.length));
}

export function ProjectWorkspace() {
  const { projectId = "", tab, sub } = useParams();
  const ctx = useApp();
  const navigate = useNavigate();
  const project = ctx.ref.projects.find((p) => p.id === projectId);
  const tabs = useTabs();
  const { rows } = useOverviewRows();
  const row = rows?.find((r) => r.project.id === projectId);
  // Inside a project, every screen works on this project; its own project chooser is hidden.
  const value = useMemo(() => ({ ...ctx, projectId, setProjectId: (id: string | null) => navigate(id ? `/p/${id}/${tab ?? ""}` : "/projects") }), [ctx, projectId, tab, navigate]);
  if (!project) return <Navigate to="/projects" replace />;
  const current = tabs.find((t) => t.key === tab) ?? tabs[0];
  if (tab && current.key !== tab) return <Navigate to={`/p/${projectId}`} replace />;
  const subTab = current.subs ? current.subs.find((s) => s.key === sub) ?? current.subs[0] : null;
  return (
    <AppContext.Provider value={value}>
      <div className="workspace">
        <div className="ws-head">
          <div className="ws-title">
            <span className="tag">{project.code}</span>
            <h1>{project.name}</h1>
            {row && <RagPill rag={row.overall} />}
          </div>
          {row?.project.clientName && <div className="muted small">{row.project.clientName}{row.project.plannedEndDate ? ` · completion ${row.project.plannedEndDate}` : ""}</div>}
          <nav className="ws-tabs" aria-label="Project sections">
            {tabs.map((t) => <NavLink key={t.key} to={`/p/${projectId}/${t.key}`} className={t.key === current.key ? "active" : ""}>{t.label}</NavLink>)}
          </nav>
        </div>
        {current.subs && current.subs.length > 1 && (
          <div className="ws-subtabs seg">
            {current.subs.map((s) => <NavLink key={s.key} to={`/p/${projectId}/${current.key}/${s.key}`} className={s.key === subTab!.key ? "on" : ""}>{s.label}</NavLink>)}
          </div>
        )}
        <div className="ws-body" key={`${projectId}-${current.key}-${subTab?.key ?? ""}`}><Suspense fallback={<Loading />}>{subTab ? subTab.el : current.el}</Suspense></div>
      </div>
    </AppContext.Provider>
  );
}


interface Pulse {
  windowDays: number;
  queries: { answered: number; avgWorkdays: number | null; onTimePct: number | null; targetWorkdays: { urgent: number; normal: number } };
  drawings: { sent: number; confirmed: number; waiting: number; onTimePct: number | null; targetWorkdays: number };
  actions: { closed: number; onTimePct: number | null; open: number; late: number };
  activity: { at: string; who: string; verb: string; number: string; title: string; path: string; kind: string }[];
}

/** Which tab a "needs attention" line belongs to, so each line opens the right place. */
function attentionTarget(text: string): { tab: string | null; label: string } {
  if (/coordination item/i.test(text)) return { tab: null, label: "Who holds what" };
  if (/programme|activit|progress|baseline|forecast finish/i.test(text)) return { tab: "programme", label: "Programme" };
  if (/submittal/i.test(text)) return { tab: "submittals", label: "Submittals" };
  if (/RFI/.test(text)) return { tab: "queries/rfis", label: "RFIs" };
  if (/site report|held up|safety/i.test(text)) return { tab: "site", label: "Site diary" };
  if (/deliver|material request/i.test(text)) return { tab: "materials", label: "Materials" };
  if (/guarantee|insurance/i.test(text)) return { tab: "money/contract", label: "Contract" };
  return { tab: null, label: "" };
}
const SEVERE = /overdue|late|expired|incident|not covered|after the|not approved|held up|no site report/i;

const scrollToBoard = () => document.getElementById("who-holds-what")?.scrollIntoView({ behavior: "smooth", block: "start" });

/** Project overview: progress and your next step first, then health, response times, what needs attention, recent activity, who holds what. */
function ProjectOverview() {
  const { projectId } = useApp();
  const { rows } = useOverviewRows();
  const r = rows?.find((x) => x.project.id === projectId);
  const pulse = useApi<Pulse>(projectId ? `/api/projects/${projectId}/pulse` : null);
  const to = (tab: string) => `/p/${projectId}/${tab}`;
  return (
    <>
      <div className="ov">
        <div className="ov-top">
          <ProgressPanel r={r} to={to} />
          <NextStep projectId={projectId!} />
        </div>
        {r && (
          <div className="health">
            <Health to={to("programme")} label="Programme" rag={r.programme?.rag ?? "none"} value={r.programme ? `${pct(r.programme.actualPct)} done` : "—"} sub={r.programme ? `plan ${pct(r.programme.plannedPct)}` : "no baseline"} />
            <Health onClick={scrollToBoard} label="Coordination" rag={r.coordination.rag} value={`${r.coordination.late} late`} sub={`${r.coordination.open} open items`} />
            {r.rfis && <Health to={to("queries/rfis")} label="RFIs" rag={r.rfis.rag} value={`${r.rfis.overdue} overdue`} sub={`${r.rfis.open} open${r.rfis.blocking ? ` · ${r.rfis.blocking} blocking` : ""}`} />}
            {r.approvals && <Health to={to("submittals")} label="Approvals" rag={r.approvals.rag} value={`${r.approvals.overdue} overdue`} sub={`${r.approvals.withConsultant} with consultant`} />}
            <Health to={to("site")} label="Site" rag={r.site.rag} value={`${r.site.headcount} people`} sub={r.site.lastReportDate ? `report ${r.site.lastReportDate}` : "no reports"} />
            <Health to={to("site")} label="Safety" rag={r.safety.rag} value={r.safety.incidents ? `${r.safety.incidents} incident${r.safety.incidents > 1 ? "s" : ""}` : "No incidents"} sub="last 30 days" />
            <Health to={to("materials")} label="Materials" rag={r.supply.rag} value={r.supply.lateDeliveries ? `${r.supply.lateDeliveries} late` : "On time"} sub="deliveries" />
          </div>
        )}
        {pulse.data && <PulseStrip p={pulse.data} />}
        <div className="ov-cols">
          {r && r.attention.length > 0 && (
            <section className="card ov-card">
              <h2>Needs attention <span className="badge grey">{r.attention.length}</span></h2>
              <ul className="att-list">
                {r.attention.map((t, i) => {
                  const target = attentionTarget(t);
                  const body = <><i className={SEVERE.test(t) ? "sev-red" : "sev-amber"} /><span>{t}</span>{target.label && <em>{target.label} →</em>}</>;
                  return <li key={i}>{target.tab ? <Link to={to(target.tab)}>{body}</Link> : <button type="button" onClick={scrollToBoard}>{body}</button>}</li>;
                })}
              </ul>
            </section>
          )}
          {pulse.data && <ActivityFeed items={pulse.data.activity} />}
        </div>
      </div>
      <div id="who-holds-what"><CoordinationBoard /></div>
    </>
  );
}

/** Progress drawn large: done against plan today, ahead or behind, and the completion date. */
function ProgressPanel({ r, to }: { r: Row | undefined; to: (tab: string) => string }) {
  const p = r?.programme;
  if (!p) {
    return (
      <section className="card ov-progress">
        <div className="ovp-head"><h2>Progress</h2><Link to={to("programme")}>Programme →</Link></div>
        <Empty>No programme yet. The planning engineer imports the P6 baseline in the Programme tab.</Empty>
      </section>
    );
  }
  const done = Math.min(100, Number(p.actualPct)), plan = Math.min(100, Number(p.plannedPct));
  const behind = p.daysAheadBehind !== null && p.daysAheadBehind < 0 ? -p.daysAheadBehind : 0;
  const ahead = p.daysAheadBehind !== null && p.daysAheadBehind > 0 ? p.daysAheadBehind : 0;
  return (
    <section className="card ov-progress">
      <div className="ovp-head"><h2>Progress</h2><Link to={to("programme")}>Programme →</Link></div>
      <div className="ovp-figs">
        <div className="ovp-big">{Math.round(done)}<small>%</small></div>
        <div className="ovp-side">
          <div><strong>done</strong> against <strong>{Math.round(plan)}%</strong> planned for today</div>
          <div className={behind ? "late-text" : "ok-text"}>{behind ? `About ${behind} days behind` : ahead ? `About ${ahead} days ahead` : "On plan"}</div>
          <div className="muted small">{p.forecastEndDate ? `Forecast finish ${p.forecastEndDate}` : ""}{p.plannedEndDate ? ` · contract completion ${p.plannedEndDate}` : ""}</div>
        </div>
      </div>
      <div className="ovp-bar" role="img" aria-label={`${Math.round(done)}% done, ${Math.round(plan)}% planned`}>
        <span style={{ width: `${done}%` }} />
        <i style={{ left: `${plan}%` }}><b>plan {Math.round(plan)}%</b></i>
      </div>
      <div className="ovp-scale"><span>Start</span><span>Completion</span></div>
    </section>
  );
}

/** The one thing this person should do next on this project. */
function NextStep({ projectId }: { projectId: string }) {
  const { can } = useApp();
  const mine = useApi<OpenItem[]>("/api/my-items");
  const items = (mine.data ?? []).filter((i) => i.projectId === projectId);
  const first = items[0];
  return (
    <section className="card ov-next">
      <h2>Your next step</h2>
      {mine.loading && !mine.data ? <Loading /> : first ? (
        <>
          <Link to={first.path} className={`next-item ${first.daysLate > 0 ? "late" : ""}`}>
            <span className="kind">{ITEM_LABEL[first.kind]}</span>
            <strong>{first.number}</strong>
            <span>{first.title}</span>
            <LateBadge daysLate={first.daysLate} dueDate={first.dueDate} />
          </Link>
          <Link to={first.path} className="btn primary">Open {first.number}</Link>
          {items.length > 1 && <Link to="/" className="small">{items.length - 1} more waiting on you →</Link>}
        </>
      ) : (
        <>
          <p className="muted">Nothing on this project is waiting on you.</p>
          {can("query.raise") && <Link to={`/queries/new?project=${projectId}`} className="btn secondary">Ask a site query</Link>}
        </>
      )}
    </section>
  );
}

/** How fast the team responds: the numbers behind "transparency". */
function PulseStrip({ p }: { p: Pulse }) {
  const tile = (label: string, value: string, meter: number | null, sub: string) => (
    <div className="pulse-tile">
      <div className="pt-label">{label}</div>
      <div className="pt-value">{value}</div>
      {meter !== null && <div className="meter"><span style={{ width: `${meter}%` }} /></div>}
      <div className="pt-sub">{sub}</div>
    </div>
  );
  const q = p.queries, d = p.drawings, a = p.actions;
  return (
    <section className="pulse" aria-label="Response times">
      <h2>How fast we respond <span className="muted small">last {p.windowDays} days</span></h2>
      <div className="pulse-grid">
        {tile("Site queries answered", q.avgWorkdays === null ? "—" : `${q.avgWorkdays} working day${q.avgWorkdays === 1 ? "" : "s"}`, q.onTimePct,
          q.answered ? `${q.onTimePct}% answered by the due date · ${q.answered} answered · target ${q.targetWorkdays.urgent} day urgent, ${q.targetWorkdays.normal} normal` : "No queries answered yet")}
        {tile("Drawing receipts confirmed in time", d.onTimePct === null ? "—" : `${d.onTimePct}%`, d.onTimePct,
          d.sent ? `${d.confirmed} of ${d.sent} confirmed · ${d.waiting} waiting · target ${d.targetWorkdays} working days` : "No drawings sent")}
        {tile("Actions closed on time", a.onTimePct === null ? "—" : `${a.onTimePct}%`, a.onTimePct,
          `${a.closed} closed · ${a.open} open${a.late ? `, ${a.late} late` : ""}`)}
      </div>
    </section>
  );
}

const dubaiDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(d);
function ago(iso: string) {
  const t = new Date(iso), now = new Date();
  const mins = Math.round((now.getTime() - t.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (dubaiDay(t) === dubaiDay(now)) return `${Math.round(mins / 60)} h ago`;
  if (dubaiDay(t) === dubaiDay(new Date(now.getTime() - 86_400_000))) return "yesterday";
  return t.toLocaleDateString("en-GB", { timeZone: "Asia/Dubai", day: "numeric", month: "short" });
}

/** Latest on the project: who did what, newest first. */
function ActivityFeed({ items }: { items: Pulse["activity"] }) {
  return (
    <section className="card ov-card">
      <h2>Latest on this project</h2>
      {!items.length ? <Empty>Nothing in the last two weeks.</Empty> : (
        <ul className="feed">
          {items.map((e, i) => (
            <li key={i}>
              <Avatar name={e.who || "?"} size={28} />
              <div>
                <div><strong>{e.who.replace(/\s*\(Demo\)/, "") || "Someone"}</strong> {e.verb} <Link to={e.path}>{e.number}</Link></div>
                <div className="muted small feed-title">{e.title}</div>
              </div>
              <time dateTime={e.at} className="muted small">{ago(e.at)}</time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Health({ label, rag, value, sub, to, onClick }: { label: string; rag: Rag; value: string; sub: string; to?: string; onClick?: () => void }) {
  const body = <><div className="h-label"><i />{label}</div><div className="h-value">{value}</div><div className="h-sub">{sub}</div></>;
  return to ? <Link to={to} className={`health-card h-${rag}`}>{body}</Link> : <button type="button" onClick={onClick} className={`health-card h-${rag}`}>{body}</button>;
}

export { Avatar };
