import { useState } from "react";
import { Link } from "react-router-dom";
import { useApi } from "../api";
import { Card, Empty, ErrorBox, Loading, Page, addDays, fmtDate, todayDubai, useApp } from "../ui";
import { ItemList, type OpenItem } from "../coord";

interface Action { kind: string; title: string; detail: string; due: string | null; overdue: boolean; owner: string | null; link: string; projectCode: string | null }
interface Dash { today: string; actions: Action[]; projects: { id: string; code: string; name: string; status: string }[] }

const KIND_LABEL: Record<string, string> = {
  approval: "Approval", my_draft: "My document", mr_uncovered: "Material shortage", po_delivery: "Delivery",
  transfer_in_transit: "Transfer", discrepancy: "Discrepancy", low_stock: "Low stock",
  rfi_overdue: "RFI late", rfi_answered: "RFI answered", rfi_review: "RFI review", rfi_returned: "RFI returned",
  submittal_overdue: "Submittal late", submittal_resubmit: "Submittal", site_report_missing: "Daily report", site_report_review: "Daily report",
};

export function Home() {
  const { me, projectId, ref, can } = useApp();
  const { data, error, loading } = useApi<Dash>("/api/dashboard");
  const project = ref.projects.find((p) => p.id === projectId);
  const actions = (data?.actions ?? []).filter((a) => !project || !a.projectCode || a.projectCode === project.code);
  const mine = useApi<OpenItem[]>("/api/my-items");
  const myItems = (mine.data ?? []).filter((i) => !project || i.projectId === project.id);
  const late = myItems.filter((i) => i.daysLate > 0).length;
  const weekEnd = addDays(todayDubai(), 7);
  const dueSoon = myItems.filter((i) => i.daysLate === 0 && i.dueDate && i.dueDate <= weekEnd).length;
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? actions : actions.slice(0, 5);
  // One clear first step for each role; everything else is under "+ New".
  const starts = [
    { label: "Ask a site query", to: "/queries/new", show: can("query.raise") },
    { label: "Write today's report", to: "/site-reports/new", show: can("sitereport.create") },
    { label: "New RFI", to: "/rfis/new", show: can("rfi.create") },
    { label: "New material request", to: "/material-requests/new", show: can("mr.create") },
    { label: "Issue stock", to: "/issues/new", show: can("stock.issue") },
    { label: "New transfer", to: "/transfers/new", show: can("stock.transfer") },
  ].filter((x) => x.show);
  return (
    <Page title={`Good ${greeting()}, ${me.fullName.split(" ")[0] === "Demo" ? me.fullName.replace(/^Demo /, "") : me.fullName.split(" ")[0]}`}
      subtitle={<>{data?.today ? new Date(`${data.today}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }) : "…"}{late ? <> · <span className="late-text">{late} late item{late > 1 ? "s" : ""} need you</span></> : myItems.length ? ` · ${myItems.length} item${myItems.length > 1 ? "s" : ""} waiting on you` : " · you're all caught up"}</>}
      actions={<>{starts.slice(0, 2).map((a, i) => <Link key={a.to} className={`btn ${i === 0 ? "primary" : "secondary"}`} to={a.to}>{a.label}</Link>)}</>}>
      <ErrorBox error={error} />
      <div className="today-stats">
        <div><b>{myItems.length}</b><span>waiting on you</span></div>
        <div className={late ? "is-late" : ""}><b>{late}</b><span>late</span></div>
        <div><b>{dueSoon}</b><span>due this week</span></div>
        <div><b>{actions.length}</b><span>to watch</span></div>
      </div>
      <Card title={<>Waiting on you <span className="badge grey">{myItems.length}</span>{late ? <span className="badge red">{late} late</span> : null}</>} actions={<Link className="btn secondary small" to="/drawings/current">Current drawings</Link>}>
        {mine.loading && !mine.data ? <Loading /> : <ItemList items={myItems} showOwner={false} empty="Nothing is waiting on you: no queries, actions or drawings to confirm." />}
      </Card>
      <Card title={<>Also worth watching <span className="badge grey">{actions.length}</span></>}>
        {loading ? <Loading /> : actions.length === 0 ? <Empty>Nothing needs your attention right now.</Empty> : (
          <ul className="action-list">
            {shown.map((a, i) => (
              <li key={i} className={a.overdue ? "overdue" : ""}>
                <Link to={a.link}>
                  <div className="action-main">
                    <span className="kind">{KIND_LABEL[a.kind] ?? a.kind}</span>
                    {a.projectCode && <span className="tag">{a.projectCode}</span>}
                    <strong>{a.title}</strong>
                  </div>
                  <div className="action-sub muted">
                    {a.detail}{a.owner ? ` · Owner: ${a.owner}` : ""}{a.due ? ` · Due ${fmtDate(a.due)}` : ""}{a.overdue ? " · OVERDUE" : ""}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {actions.length > 5 && <button type="button" className="btn ghost small show-more" onClick={() => setShowAll((x) => !x)}>{showAll ? "Show fewer" : `Show all ${actions.length}`}</button>}
      </Card>
      <Card title="Your projects" actions={<Link className="btn ghost small" to="/projects">All projects →</Link>}>
        <div className="grid cards">
          {(data?.projects ?? []).map((p) => (
            <Link key={p.id} to={`/p/${p.id}`} className="project-card">
              <div><span className="tag">{p.code}</span></div>
              <div>{p.name}</div>
              <div className="muted small">{p.status}</div>
            </Link>
          ))}
        </div>
      </Card>
    </Page>
  );
}

const greeting = () => {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dubai", hour: "2-digit", hour12: false }).format(new Date()));
  return h < 12 ? "morning" : h < 17 ? "afternoon" : "evening";
};
