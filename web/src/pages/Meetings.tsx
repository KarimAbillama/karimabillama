import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { post, put, useApi, type ApiError } from "../api";
import { Card, Empty, ErrorBox, Field, Loading, Page, addDays, fmtDate, fmtDateTime, todayDubai, useApp } from "../ui";
import { Attachments, FileLinks, LateBadge, OwnerSelect, WhatsAppButton, ownerFields, type StoredFile } from "../coord";
import { History } from "./History";

const TYPES: Record<string, string> = { progress: "Progress", coordination: "Coordination", design: "Design", safety: "Safety", client: "Client", subcontractor: "Subcontractor", other: "Other" };
const ACTION_STATUS: Record<string, [string, string]> = { open: ["Open", "amber"], done: ["Done", "green"], cancelled: ["Cancelled", "grey"] };

export interface ActionRow {
  id: string; number: string; projectId: string; projectCode: string; meetingId: string | null; meetingNumber: string | null; meetingTitle: string | null; title: string; details: string | null;
  ownerUserId: string | null; ownerCompanyId: string | null; ownerName: string | null; dueDate: string; priority: "normal" | "urgent"; status: string; closeNote: string | null; closedAt: string | null;
  closedByName: string | null; createdByName: string; daysLate: number; version: number;
}
interface MeetingRow { id: string; number: string; projectCode: string; type: string; title: string; meetingDate: string; status: string; actionCount: number; openActions: number; lateActions: number }
interface MeetingDetail {
  id: string; number: string; projectId: string; projectCode: string; projectName: string; type: string; title: string; meetingDate: string; location: string | null; attendees: string | null;
  minutes: string; nextMeetingDate: string | null; status: string; issuedAt: string | null; createdByName: string; version: number; actions: ActionRow[]; can: { edit: boolean; addActions: boolean };
}

export function MeetingList() {
  const { ref, projectId: selected, can } = useApp();
  const [search] = useSearchParams();
  const [projectId, setProjectId] = useState(search.get("project") ?? selected ?? "");
  const { data, error, loading } = useApi<MeetingRow[]>(`/api/meetings${projectId ? `?projectId=${projectId}` : ""}`);
  return (
    <Page title="Meetings" subtitle="Minutes of meeting with actions. Every action has one owner and a due date, and lands in that person's list."
      actions={can("meeting.manage") && <Link className="btn primary" to={`/meetings/new${projectId ? `?project=${projectId}` : ""}`}>New minutes</Link>}>
      <div className="filters"><select aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)}><option value="">All my projects</option>{ref.projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}</select></div>
      <ErrorBox error={error} />
      <Card>
        {loading ? <Loading /> : !data?.length ? <Empty>No minutes yet.</Empty> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Minutes</th><th>Date</th><th>Meeting</th><th className="num">Actions open</th><th>Status</th></tr></thead>
            <tbody>{data.map((m) => (
              <tr key={m.id}>
                <td><Link to={`/meetings/${m.id}`}>{m.number}</Link><div className="muted small">{m.projectCode}</div></td><td>{fmtDate(m.meetingDate)}</td>
                <td>{m.title}<div className="muted small">{TYPES[m.type]}</div></td>
                <td className="num">{m.openActions} / {m.actionCount}{m.lateActions ? <span className="badge red">{m.lateActions} late</span> : null}</td>
                <td><span className={`badge ${m.status === "issued" ? "green" : "grey"}`}>{m.status}</span></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
    </Page>
  );
}

interface DraftAction { title: string; owner: string; dueDate: string; priority: string }

export function MeetingForm() {
  const { id } = useParams();
  const editing = !!id;
  const { ref, projectId: selected } = useApp();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const { data: existing } = useApi<MeetingDetail>(editing ? `/api/meetings/${id}` : null);
  const [loaded, setLoaded] = useState(false);
  const [projectId, setProjectId] = useState(search.get("project") || selected || ref.projects[0]?.id || "");
  const [v, setV] = useState({ type: "coordination", title: "", meetingDate: todayDubai(), location: "", attendees: "", minutes: "", nextMeetingDate: "" });
  const [acts, setActs] = useState<DraftAction[]>([{ title: "", owner: "", dueDate: addDays(todayDubai(), 7), priority: "normal" }]);
  const [err, setErr] = useState<ApiError | null>(null);
  if (editing && existing && !loaded) {
    setLoaded(true); setProjectId(existing.projectId);
    setV({ type: existing.type, title: existing.title, meetingDate: existing.meetingDate, location: existing.location ?? "", attendees: existing.attendees ?? "", minutes: existing.minutes, nextMeetingDate: existing.nextMeetingDate ?? "" });
  }
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });
  const body = { ...v, location: v.location || null, attendees: v.attendees || null, nextMeetingDate: v.nextMeetingDate || null };
  const save = async () => {
    setErr(null);
    try {
      if (editing) { await put(`/api/meetings/${id}`, { ...body, version: existing!.version }); navigate(`/meetings/${id}`); return; }
      const m = await post<{ id: string }>("/api/meetings", { ...body, projectId, actions: acts.filter((a) => a.title.trim()).map((a) => ({ title: a.title, ...ownerFields(a.owner), dueDate: a.dueDate, priority: a.priority })) });
      navigate(`/meetings/${m.id}`);
    } catch (e) { setErr(e as ApiError); }
  };
  const incomplete = acts.some((a) => a.title.trim() && !a.owner);
  return (
    <Page title={editing ? `Edit ${existing?.number ?? ""}` : "New minutes of meeting"} back={editing ? `/meetings/${id}` : "/meetings"}>
      <Card>
        <div className="form-grid">
          {!editing && <Field label="Project"><select value={projectId} onChange={(e) => setProjectId(e.target.value)}>{ref.projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}</select></Field>}
          <Field label="Type"><select value={v.type} onChange={set("type")}>{Object.entries(TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field label="Title"><input value={v.title} onChange={set("title")} placeholder="e.g. Weekly MEP coordination #12" /></Field>
          <Field label="Date"><input type="date" value={v.meetingDate} onChange={set("meetingDate")} /></Field>
          <Field label="Location"><input value={v.location} onChange={set("location")} placeholder="Site office" /></Field>
          <Field label="Next meeting"><input type="date" value={v.nextMeetingDate} onChange={set("nextMeetingDate")} /></Field>
        </div>
        <Field label="Attendees"><textarea rows={2} value={v.attendees} onChange={set("attendees")} placeholder="Names and companies" /></Field>
        <Field label="Minutes (points discussed and decided)"><textarea rows={8} value={v.minutes} onChange={set("minutes")} placeholder={"1. Level 4 ceiling: duct clash resolved by rerouting sprinkler branch.\n2. ..."} /></Field>
      </Card>
      {!editing && (
        <Card title="Actions agreed" actions={<button className="btn secondary small" onClick={() => setActs([...acts, { title: "", owner: "", dueDate: addDays(todayDubai(), 7), priority: "normal" }])}>Add action</button>}>
          {acts.map((a, i) => (
            <div key={i} className="form-grid action-row">
              <Field label={`Action ${i + 1}`}><input value={a.title} onChange={(e) => setActs(acts.map((x, j) => j === i ? { ...x, title: e.target.value } : x))} placeholder="What must be done" /></Field>
              <Field label="Owner"><OwnerSelect projectId={projectId} value={a.owner} onChange={(o) => setActs(acts.map((x, j) => j === i ? { ...x, owner: o } : x))} label={`Owner of action ${i + 1}`} /></Field>
              <Field label="Due"><input type="date" value={a.dueDate} onChange={(e) => setActs(acts.map((x, j) => j === i ? { ...x, dueDate: e.target.value } : x))} /></Field>
              <Field label="Priority"><select value={a.priority} onChange={(e) => setActs(acts.map((x, j) => j === i ? { ...x, priority: e.target.value } : x))}><option value="normal">Normal</option><option value="urgent">Urgent</option></select></Field>
            </div>
          ))}
          {incomplete && <div className="notice">Every action needs an owner.</div>}
        </Card>
      )}
      <ErrorBox error={err} />
      <div className="actions"><button className="btn primary" disabled={!v.title || incomplete} onClick={save}>Save draft</button></div>
    </Page>
  );
}

export function MeetingDetail() {
  const { id } = useParams();
  const { data: m, error, loading, reload } = useApi<MeetingDetail>(`/api/meetings/${id}`);
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  if (loading && !m) return <Loading />;
  if (!m) return <ErrorBox error={error} />;
  const issue = async () => { setErr(null); try { await post(`/api/meetings/${m.id}/issue`); reload(); } catch (e) { setErr(e as ApiError); } };
  return (
    <Page back="/meetings" title={<>{m.number} <span className={`badge ${m.status === "issued" ? "green" : "grey"}`}>{m.status}</span></>}
      subtitle={`${m.projectCode} · ${TYPES[m.type]} meeting · ${fmtDate(m.meetingDate)}${m.location ? ` · ${m.location}` : ""}`}
      actions={<>
        {m.can.edit && <Link className="btn secondary" to={`/meetings/${m.id}/edit`}>Edit</Link>}
        {m.can.edit && <button className="btn primary" onClick={issue}>Issue minutes</button>}
        <button className="btn secondary" onClick={() => window.print()}>Print / PDF</button>
        <WhatsAppButton path={`/meetings/${m.id}`} text={`Minutes ${m.number}: ${m.title} (${fmtDate(m.meetingDate)}) — ${m.actions.filter((a) => a.status === "open").length} open actions`} />
      </>}>
      <ErrorBox error={err} />
      <Card title={m.title}>
        {m.attendees && <p className="small"><strong>Attendees:</strong> {m.attendees}</p>}
        <p className="prewrap">{m.minutes || <span className="muted">No minutes written yet.</span>}</p>
        {m.nextMeetingDate && <p className="small"><strong>Next meeting:</strong> {fmtDate(m.nextMeetingDate)}</p>}
        <p className="muted small">Written by {m.createdByName}{m.issuedAt ? ` · issued ${fmtDateTime(m.issuedAt)} (locked)` : " · draft, can still be edited"}</p>
      </Card>
      <Card title="Actions" actions={m.can.addActions && <button className="btn secondary small" onClick={() => setAdding((x) => !x)}>Add action</button>}>
        <ActionTable rows={m.actions} />
        {adding && <ActionForm projectId={m.projectId} meetingId={m.id} onDone={() => { setAdding(false); reload(); }} />}
      </Card>
      <History type="meeting" id={m.id} />
    </Page>
  );
}

export function ActionTable({ rows }: { rows: ActionRow[] }) {
  if (!rows.length) return <Empty>No actions.</Empty>;
  return (
    <div className="table-wrap"><table>
      <thead><tr><th>Action</th><th>What</th><th>Owner</th><th>Due</th><th>Status</th></tr></thead>
      <tbody>{rows.map((a) => (
        <tr key={a.id}>
          <td><Link to={`/actions/${a.id}`}>{a.number}</Link><div className="muted small">{a.projectCode}{a.meetingNumber ? ` · ${a.meetingNumber}` : ""}</div></td>
          <td>{a.title}{a.priority === "urgent" && <span className="badge red">urgent</span>}</td><td>{a.ownerName}</td>
          <td>{a.status === "open" ? <LateBadge daysLate={a.daysLate} dueDate={a.dueDate} /> : fmtDate(a.dueDate)}</td>
          <td><span className={`badge ${ACTION_STATUS[a.status][1]}`}>{ACTION_STATUS[a.status][0]}</span></td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}

export function ActionForm({ projectId, meetingId, onDone }: { projectId: string; meetingId?: string; onDone: (id: string) => void }) {
  const [v, setV] = useState({ title: "", details: "", owner: "", dueDate: addDays(todayDubai(), 7), priority: "normal" });
  const [err, setErr] = useState<ApiError | null>(null);
  const save = async () => {
    setErr(null);
    try { const a = await post<{ id: string }>("/api/actions", { projectId, meetingId: meetingId ?? null, title: v.title, details: v.details || null, ...ownerFields(v.owner), dueDate: v.dueDate, priority: v.priority }); onDone(a.id); }
    catch (e) { setErr(e as ApiError); }
  };
  return (
    <div className="progress-form">
      <div className="form-grid">
        <Field label="Action"><input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder="What must be done" /></Field>
        <Field label="Owner"><OwnerSelect projectId={projectId} value={v.owner} onChange={(o) => setV({ ...v, owner: o })} /></Field>
        <Field label="Due"><input type="date" value={v.dueDate} onChange={(e) => setV({ ...v, dueDate: e.target.value })} /></Field>
        <Field label="Priority"><select value={v.priority} onChange={(e) => setV({ ...v, priority: e.target.value })}><option value="normal">Normal</option><option value="urgent">Urgent</option></select></Field>
      </div>
      <Field label="Details"><textarea rows={2} value={v.details} onChange={(e) => setV({ ...v, details: e.target.value })} /></Field>
      <ErrorBox error={err} />
      <div className="actions"><button className="btn primary small" disabled={!v.title || !v.owner} onClick={save}>Save action</button></div>
    </div>
  );
}

export function ActionList() {
  const { ref, projectId: selected, can } = useApp();
  const [search] = useSearchParams();
  const [projectId, setProjectId] = useState(search.get("project") ?? selected ?? "");
  const [mine, setMine] = useState(search.get("mine") === "1");
  const [status, setStatus] = useState("open");
  const qs = new URLSearchParams({ ...(projectId ? { projectId } : {}), ...(status ? { status } : {}), ...(mine ? { mine: "true" } : {}) });
  const { data, error, loading } = useApi<ActionRow[]>(`/api/actions?${qs}`);
  return (
    <Page title="Actions" subtitle="Every action with its owner and due date, from meetings or raised directly."
      actions={can("action.create") && <Link className="btn primary" to={`/actions/new${projectId ? `?project=${projectId}` : ""}`}>New action</Link>}>
      <div className="filters">
        <select aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)}><option value="">All my projects</option>{ref.projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}</select>
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="open">Open</option><option value="done">Done</option><option value="">All</option></select>
        <label className="check"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Mine only</label>
      </div>
      <ErrorBox error={error} />
      <Card>{loading ? <Loading /> : <ActionTable rows={data ?? []} />}</Card>
    </Page>
  );
}

export function ActionNew() {
  const { ref, projectId: selected } = useApp();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const [projectId, setProjectId] = useState(search.get("project") || selected || ref.projects[0]?.id || "");
  return (
    <Page title="New action" back="/actions">
      <Card>
        <Field label="Project"><select value={projectId} onChange={(e) => setProjectId(e.target.value)}>{ref.projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}</select></Field>
        <ActionForm key={projectId} projectId={projectId} onDone={(id) => navigate(`/actions/${id}`)} />
      </Card>
    </Page>
  );
}

export function ActionDetail() {
  const { id } = useParams();
  const { data: a, error, loading, reload } = useApi<ActionRow & { files: StoredFile[]; can: { complete: boolean; manage: boolean } }>(`/api/actions/${id}`);
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [mode, setMode] = useState<"" | "change" | "cancel">("");
  const [due, setDue] = useState("");
  const [owner, setOwner] = useState("");
  const [err, setErr] = useState<ApiError | null>(null);
  const run = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); setMode(""); setNote(""); setFiles([]); reload(); } catch (e) { setErr(e as ApiError); } };
  if (loading && !a) return <Loading />;
  if (!a) return <ErrorBox error={error} />;
  return (
    <Page back="/actions" title={<>{a.number} <span className={`badge ${ACTION_STATUS[a.status][1]}`}>{ACTION_STATUS[a.status][0]}</span></>}
      subtitle={`${a.projectCode}${a.meetingNumber ? ` · from ${a.meetingNumber} ${a.meetingTitle}` : ""} · raised by ${a.createdByName}`}
      actions={a.status === "open" && <WhatsAppButton path={`/actions/${a.id}`} text={`Action ${a.number}: ${a.title} — owner ${a.ownerName}, due ${a.dueDate}`} />}>
      <Card title={a.title}>
        {a.details && <p className="prewrap">{a.details}</p>}
        <p>Owner: <strong>{a.ownerName}</strong> · {a.status === "open" ? <LateBadge daysLate={a.daysLate} dueDate={a.dueDate} /> : `due ${fmtDate(a.dueDate)}`}</p>
        {a.closeNote && <p className="small"><strong>{a.status === "done" ? "How it was done" : "Why cancelled"}:</strong> {a.closeNote} ({a.closedByName}, {fmtDateTime(a.closedAt)})</p>}
        <FileLinks files={a.files} />
      </Card>
      <ErrorBox error={err} />
      {a.can.complete && (
        <Card title="Mark as done">
          <input aria-label="How it was done" value={note} onChange={(e) => setNote(e.target.value)} placeholder="How it was done (required if you are not the owner)" />
          <Attachments projectId={a.projectId} value={files} onChange={setFiles} label="Evidence (photo / file)" />
          <div className="actions"><button className="btn primary" onClick={() => run(() => post(`/api/actions/${a.id}/complete`, { note: note || null, fileIds: files.map((f) => f.id) }))}>Done</button></div>
        </Card>
      )}
      {a.can.manage && (
        <div className="actions">
          <button className="btn secondary" onClick={() => { setMode("change"); setDue(a.dueDate); }}>Change date or owner</button>
          <button className="btn secondary" onClick={() => setMode("cancel")}>Cancel action</button>
        </div>
      )}
      {mode && (
        <Card>
          {mode === "change" && <div className="form-grid">
            <Field label="New due date"><input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
            <Field label="New owner (optional)"><OwnerSelect projectId={a.projectId} value={owner} onChange={setOwner} label="New owner" /></Field>
          </div>}
          <Field label={mode === "change" ? "Why" : "Reason"}><input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="actions">
            <button className="btn primary" disabled={!note.trim()} onClick={() => run(() => mode === "change"
              ? put(`/api/actions/${a.id}`, { dueDate: due, ...(owner ? ownerFields(owner) : {}), note, version: a.version })
              : post(`/api/actions/${a.id}/cancel`, { reason: note }))}>Save</button>
            <button className="btn secondary" onClick={() => setMode("")}>Back</button>
          </div>
        </Card>
      )}
      <History type="action" id={a.id} />
    </Page>
  );
}
