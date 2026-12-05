/**
 * Version 3: project-first navigation. "Projects" lists the person's projects as cards; opening one
 * gives a single workspace with tabs, so every module of that project is one click away.
 * Existing screens are reused inside the tabs with the project already chosen.
 */
import { useMemo, type ReactNode } from "react";
import { Link, NavLink, Navigate, useNavigate, useParams } from "react-router-dom";
import { useApi } from "../api";
import { AppContext, Empty, Loading, useApp } from "../ui";
import { Avatar } from "../shell";
import { CoordinationBoard } from "./Coordination";
import { CurrentDrawings, DrawingList } from "./Drawings";
import { QueryList } from "./Queries";
import { RfiList } from "./Rfis";
import { SubmittalList } from "./Submittals";
import { ActionList, MeetingList } from "./Meetings";
import { ProgrammePage } from "./Programme";
import { SiteReportList } from "./SiteReports";
import { MrList } from "./MaterialRequests";
import { PoList } from "./PurchaseOrders";
import { StockPage } from "./Stock";
import { ContractPage } from "./Contract";
import { BoqPage } from "./Boq";

type Rag = "red" | "amber" | "green" | "none";
interface Row {
  project: { id: string; code: string; name: string; status: string; clientName: string | null; plannedEndDate: string | null };
  overall: Rag;
  programme: { plannedPct: string; actualPct: string; daysAheadBehind: number | null; rag: Rag } | null;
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
        <div className="ws-body" key={`${projectId}-${current.key}-${subTab?.key ?? ""}`}>{subTab ? subTab.el : current.el}</div>
      </div>
    </AppContext.Provider>
  );
}

/** Project overview: health at a glance, what needs attention, then who holds what. */
function ProjectOverview() {
  const { projectId } = useApp();
  const { rows } = useOverviewRows();
  const r = rows?.find((x) => x.project.id === projectId);
  return (
    <>
      {r && (
        <div className="health">
          <Health label="Programme" rag={r.programme?.rag ?? "none"} value={r.programme ? `${pct(r.programme.actualPct)} done` : "—"} sub={r.programme ? `plan ${pct(r.programme.plannedPct)}${r.programme.daysAheadBehind !== null && r.programme.daysAheadBehind < 0 ? ` · ${-r.programme.daysAheadBehind}d behind` : ""}` : "no baseline"} />
          <Health label="Coordination" rag={r.coordination.rag} value={`${r.coordination.late} late`} sub={`${r.coordination.open} open items`} />
          {r.rfis && <Health label="RFIs" rag={r.rfis.rag} value={`${r.rfis.overdue} overdue`} sub={`${r.rfis.open} open${r.rfis.blocking ? ` · ${r.rfis.blocking} blocking` : ""}`} />}
          {r.approvals && <Health label="Approvals" rag={r.approvals.rag} value={`${r.approvals.overdue} overdue`} sub={`${r.approvals.withConsultant} with consultant`} />}
          <Health label="Site" rag={r.site.rag} value={`${r.site.headcount} people`} sub={r.site.lastReportDate ? `report ${r.site.lastReportDate}` : "no reports"} />
          <Health label="Safety" rag={r.safety.rag} value={r.safety.incidents ? `${r.safety.incidents} incident(s)` : "No incidents"} sub="last 30 days" />
          <Health label="Materials" rag={r.supply.rag} value={r.supply.lateDeliveries ? `${r.supply.lateDeliveries} late` : "On time"} sub="deliveries" />
        </div>
      )}
      {r && r.attention.length > 0 && (
        <section className="card attention-card">
          <h2>Needs attention</h2>
          <ul>{r.attention.map((t, i) => <li key={i}>{t}</li>)}</ul>
        </section>
      )}
      <CoordinationBoard />
    </>
  );
}

function Health({ label, rag, value, sub }: { label: string; rag: Rag; value: string; sub: string }) {
  return <div className={`health-card h-${rag}`}><div className="h-label"><i />{label}</div><div className="h-value">{value}</div><div className="h-sub">{sub}</div></div>;
}

export { Avatar };
