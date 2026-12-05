import { useState } from "react";
import { Link } from "react-router-dom";
import { useApi } from "../api";
import { Card, Empty, ErrorBox, Loading, Page, useApp } from "../ui";
import { ItemList, WhatsAppButton, type OpenItem } from "../coord";
import { Avatar } from "../shell";
import { ProjectPicker, usePageProject } from "../projectPicker";

interface Board { totals: { open: number; late: number; blocking: number }; groups: { owner: OpenItem["owner"]; items: OpenItem[]; late: number; worst: number }[] }
const KIND_OF_OWNER: Record<string, string> = { user: "EDGE", company: "Subcontractor / company", consultant: "Consultant", edge: "EDGE team" };

/** Every open item on a project, grouped by who holds it, late first: the shared picture for site and office. */
export function CoordinationBoard() {
  const { can } = useApp();
  const [projectId, setProjectId] = usePageProject();
  const [lateOnly, setLateOnly] = useState(false);
  const { data, error, loading } = useApi<Board>(projectId ? `/api/projects/${projectId}/coordination` : null);
  const groups = (data?.groups ?? []).map((g) => ({ ...g, items: lateOnly ? g.items.filter((i) => i.daysLate > 0) : g.items })).filter((g) => g.items.length);
  return (
    <Page title="Who holds what" subtitle="Every open site query, action, drawing receipt, RFI and submittal, grouped by the person or company it waits on. Late first."
      actions={<>
        {can("query.raise") && <Link className="btn primary" to={`/queries/new?project=${projectId}`}>New site query</Link>}
        {can("action.create") && <Link className="btn secondary" to={`/actions/new?project=${projectId}`}>New action</Link>}
        {can("meeting.manage") && <Link className="btn secondary" to={`/meetings/new?project=${projectId}`}>Minutes of meeting</Link>}
      </>}>
      <ProjectPicker value={projectId} onChange={setProjectId} />
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : data && (<>
        <div className="kpis">
          <div className="kpi"><div className="muted small">Open items</div><div className="kpi-value">{data.totals.open}</div></div>
          <div className={`kpi ${data.totals.late ? "kpi-red" : "kpi-green"}`}><div className="muted small">Late</div><div className="kpi-value">{data.totals.late}</div></div>
          <div className={`kpi ${data.totals.blocking ? "kpi-red" : ""}`}><div className="muted small">Late and holding up site work</div><div className="kpi-value">{data.totals.blocking}</div></div>
        </div>
        <label className="check"><input type="checkbox" checked={lateOnly} onChange={(e) => setLateOnly(e.target.checked)} /> Show late items only</label>
        {!groups.length ? <Card><Empty>{lateOnly ? "Nothing is late." : "Nothing open on this project."}</Empty></Card> : groups.map((g) => (
          <Card key={`${g.owner.kind}-${g.owner.id ?? g.owner.name}`} className={g.late ? "rag-edge-red" : ""}
            title={<><Avatar name={g.owner.name || "?"} size={30} />{g.owner.name || "—"} <span className="muted small">{KIND_OF_OWNER[g.owner.kind]}</span> <span className="badge grey">{g.items.length} open</span>{g.late ? <span className="badge red">{g.late} late</span> : null}</>}
            actions={g.owner.kind === "user" && <WhatsAppButton phone={g.owner.phone} path={`/today`} label="Remind on WhatsApp"
              text={`Hi ${g.owner.name.split(" ")[0]}, ${g.items.length} item(s) are waiting on you in EDGE SCM${g.late ? `, ${g.late} late` : ""}: ${g.items.slice(0, 3).map((i) => i.number).join(", ")}${g.items.length > 3 ? "…" : ""}`} />}>
            <ItemList items={g.items} showOwner={false} empty="Nothing open." />
          </Card>
        ))}
      </>)}
    </Page>
  );
}
