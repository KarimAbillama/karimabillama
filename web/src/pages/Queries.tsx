import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { post, useApi, type ApiError } from "../api";
import { Card, Empty, ErrorBox, Field, Loading, Page, fmtDate, fmtDateTime, useApp } from "../ui";
import { Attachments, FileLinks, LateBadge, OwnerSelect, WhatsAppButton, ownerFields, type StoredFile } from "../coord";
import { History } from "./History";

const DISCIPLINES = ["architectural", "structural", "civil", "mechanical", "electrical", "plumbing", "fire", "landscape", "other"];
const STATUS: Record<string, [string, string]> = { open: ["Waiting for answer", "amber"], answered: ["Answered — to close", "blue"], closed: ["Closed", "green"], escalated: ["Sent as RFI", "blue"], cancelled: ["Cancelled", "grey"] };

interface QueryRow {
  id: string; number: string; projectId: string; projectCode: string; discipline: string; subject: string; question: string; location: string | null; blockedActivity: string | null;
  priority: "normal" | "urgent"; assigneeUserId: string | null; assigneeName: string | null; dueDate: string; status: string; answer: string | null; answeredByName: string | null; answeredAt: string | null;
  raisedBy: string; raisedByName: string; createdAt: string; rfiId: string | null; rfiNumber: string | null; daysLate: number; waitingOn: string | null; version: number;
}
interface QueryDetail extends QueryRow {
  events: { id: number; fromStatus: string | null; toStatus: string; note: string | null; byName: string; at: string }[];
  files: StoredFile[]; answerFiles: StoredFile[]; can: { answer: boolean; close: boolean; manage: boolean; escalate: boolean };
}

export function QueryList() {
  const { ref, projectId: selected, can } = useApp();
  const [search] = useSearchParams();
  const [projectId, setProjectId] = useState(search.get("project") ?? selected ?? "");
  const [status, setStatus] = useState("active");
  const [mine, setMine] = useState(false);
  const qs = new URLSearchParams({ ...(projectId ? { projectId } : {}), ...(status ? { status } : {}), ...(mine ? { mine: "true" } : {}) });
  const { data, error, loading } = useApi<QueryRow[]>(`/api/queries?${qs}`);
  return (
    <Page title="Site queries" subtitle="Questions from site to the office, the design team or a subcontractor. Each has one person to answer and a due date."
      actions={can("query.raise") && <Link className="btn primary" to={`/queries/new${projectId ? `?project=${projectId}` : ""}`}>New query</Link>}>
      <div className="filters">
        <select aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)}><option value="">All my projects</option>{ref.projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}</select>
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="active">Open and answered</option><option value="">All</option>{Object.entries(STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
        <label className="check"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Mine only</label>
      </div>
      <ErrorBox error={error} />
      <Card>
        {loading ? <Loading /> : !data?.length ? <Empty>No queries.</Empty> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Query</th><th>Subject</th><th>Asked by</th><th>With</th><th>Due</th><th>Status</th></tr></thead>
            <tbody>{data.map((q) => (
              <tr key={q.id}>
                <td><Link to={`/queries/${q.id}`}>{q.number}</Link><div className="muted small">{q.projectCode}</div></td>
                <td>{q.subject}{q.priority === "urgent" && <span className="badge red">urgent</span>}{q.blockedActivity && <div className="muted small">Holding up: {q.blockedActivity}</div>}</td>
                <td>{q.raisedByName}</td><td>{q.status === "answered" ? q.raisedByName : q.assigneeName}</td>
                <td>{q.status === "open" ? <LateBadge daysLate={q.daysLate} dueDate={q.dueDate} /> : "—"}</td>
                <td><span className={`badge ${STATUS[q.status][1]}`}>{STATUS[q.status][0]}</span></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
    </Page>
  );
}

export function QueryForm() {
  const { ref, projectId: selected } = useApp();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const [projectId, setProjectId] = useState(search.get("project") || selected || ref.projects[0]?.id || "");
  const [v, setV] = useState({ discipline: "architectural", subject: "", question: "", location: "", blockedActivity: "", priority: "normal", owner: "" });
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const q = await post<{ id: string }>("/api/queries", { projectId, discipline: v.discipline, subject: v.subject, question: v.question, location: v.location || null, blockedActivity: v.blockedActivity || null,
        priority: v.priority, ...ownerFields(v.owner, ["assigneeUserId", "assigneeCompanyId"]), fileIds: files.map((f) => f.id) });
      navigate(`/queries/${q.id}`);
    } catch (e) { setErr(e as ApiError); } finally { setBusy(false); }
  };
  return (
    <Page title="New site query" back="/queries" subtitle="Ask one person; they get it in their list and by email, with a due date.">
      <Card>
        <div className="form-grid">
          <Field label="Project"><select value={projectId} onChange={(e) => { setProjectId(e.target.value); setV({ ...v, owner: "" }); setFiles([]); }}>{ref.projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}</select></Field>
          <Field label="Discipline"><select value={v.discipline} onChange={set("discipline")}>{DISCIPLINES.map((d) => <option key={d} value={d}>{d}</option>)}</select></Field>
          <Field label="Who should answer"><OwnerSelect projectId={projectId} value={v.owner} onChange={(o) => setV({ ...v, owner: o })} label="Who should answer" /></Field>
          <Field label="Priority" hint="Urgent: due next working day. Normal: within 3 working days."><select value={v.priority} onChange={set("priority")}><option value="normal">Normal</option><option value="urgent">Urgent — work is stopped</option></select></Field>
        </div>
        <Field label="Subject"><input value={v.subject} onChange={set("subject")} placeholder="e.g. Duct clashes with beam at grid C/4" /></Field>
        <Field label="Question"><textarea rows={4} value={v.question} onChange={set("question")} placeholder="What do you need to know? Mention drawing numbers." /></Field>
        <div className="form-grid">
          <Field label="Location"><input value={v.location} onChange={set("location")} placeholder="e.g. Level 4, grid C/4" /></Field>
          <Field label="Work it is holding up (if any)"><input value={v.blockedActivity} onChange={set("blockedActivity")} placeholder="e.g. Ceiling closing L4" /></Field>
        </div>
        {projectId && <Attachments projectId={projectId} value={files} onChange={setFiles} />}
        <ErrorBox error={err} />
        <div className="actions"><button className="btn primary" disabled={busy || !v.subject || !v.question || !v.owner} onClick={save}>{busy ? "Sending…" : "Send query"}</button></div>
      </Card>
    </Page>
  );
}

export function QueryDetail() {
  const { id } = useParams();
  const { ref } = useApp();
  const { data: q, error, loading, reload } = useApi<QueryDetail>(`/api/queries/${id}`);
  const [answer, setAnswer] = useState("");
  const [answerFiles, setAnswerFiles] = useState<StoredFile[]>([]);
  const [note, setNote] = useState("");
  const [owner, setOwner] = useState("");
  const [mode, setMode] = useState<"" | "return" | "reassign" | "cancel">("");
  const [err, setErr] = useState<ApiError | null>(null);
  const navigate = useNavigate();
  const run = async (url: string, body: unknown, after?: (r: unknown) => void) => {
    setErr(null);
    try { const r = await post(url, body); setMode(""); setNote(""); setAnswer(""); setAnswerFiles([]); if (after) after(r); else reload(); } catch (e) { setErr(e as ApiError); }
  };
  if (loading && !q) return <Loading />;
  if (!q) return <ErrorBox error={error} />;
  const project = ref.projects.find((p) => p.id === q.projectId);
  return (
    <Page back="/queries" title={<>{q.number} <span className={`badge ${STATUS[q.status][1]}`}>{STATUS[q.status][0]}</span>{q.priority === "urgent" && <span className="badge red">urgent</span>}</>}
      subtitle={`${project?.code ?? q.projectCode} · ${q.discipline} · raised by ${q.raisedByName} on ${fmtDate(q.createdAt)}`}
      actions={<WhatsAppButton path={`/queries/${q.id}`} text={`${q.number} ${q.subject}${q.status === "open" ? ` — please answer by ${q.dueDate}` : ""}`} />}>
      <Card title={q.subject}>
        <p className="prewrap">{q.question}</p>
        <div className="muted small">{q.location && <>Location: {q.location} · </>}{q.blockedActivity && <>Holding up: <strong>{q.blockedActivity}</strong> · </>}
          With <strong>{q.status === "answered" ? q.raisedByName : q.assigneeName}</strong>{q.status === "open" && <> · <LateBadge daysLate={q.daysLate} dueDate={q.dueDate} /></>}</div>
        <FileLinks files={q.files} />
      </Card>
      {q.answer && <Card title={`Answer from ${q.answeredByName ?? "—"}`}><p className="prewrap">{q.answer}</p><div className="muted small">{fmtDateTime(q.answeredAt)}</div><FileLinks files={q.answerFiles} /></Card>}
      {q.rfiId && <div className="notice">Sent to the consultant as <Link to={`/rfis/${q.rfiId}`}>{q.rfiNumber}</Link>.</div>}
      <ErrorBox error={err} />
      {q.can.answer && (
        <Card title="Answer">
          <textarea rows={4} aria-label="Answer" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="The answer site needs. Attach a sketch or marked-up drawing if it helps." />
          <Attachments projectId={q.projectId} value={answerFiles} onChange={setAnswerFiles} label="Sketch / photo" />
          <div className="actions"><button className="btn primary" disabled={!answer.trim()} onClick={() => run(`/api/queries/${q.id}/answer`, { answer, fileIds: answerFiles.map((f) => f.id), version: q.version })}>Send answer</button></div>
        </Card>
      )}
      <div className="actions">
        {q.can.close && <button className="btn primary" onClick={() => run(`/api/queries/${q.id}/close`, {})}>Close — answer is enough</button>}
        {q.can.close && <button className="btn secondary" onClick={() => setMode("return")}>Send back — still unclear</button>}
        {q.can.manage && q.status === "open" && <button className="btn secondary" onClick={() => setMode("reassign")}>Pass to someone else</button>}
        {q.can.escalate && <button className="btn secondary" onClick={() => run(`/api/queries/${q.id}/escalate`, {}, (r) => navigate(`/rfis/${(r as { rfiId: string }).rfiId}`))}>Turn into an RFI to the consultant</button>}
        {(q.can.manage || q.can.close) && ["open", "answered"].includes(q.status) && <button className="btn secondary" onClick={() => setMode("cancel")}>Cancel</button>}
      </div>
      {mode && (
        <Card>
          {mode === "reassign" && <Field label="Pass to"><OwnerSelect projectId={q.projectId} value={owner} onChange={setOwner} label="Pass to" /></Field>}
          <Field label={mode === "return" ? "What is still unclear?" : mode === "reassign" ? "Why?" : "Reason for cancelling"}><input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="actions">
            <button className="btn primary" disabled={!note.trim() || (mode === "reassign" && !owner)} onClick={() => mode === "return" ? run(`/api/queries/${q.id}/return`, { note })
              : mode === "reassign" ? run(`/api/queries/${q.id}/reassign`, { ...ownerFields(owner, ["userId", "companyId"]), note }) : run(`/api/queries/${q.id}/cancel`, { reason: note })}>Save</button>
            <button className="btn secondary" onClick={() => setMode("")}>Back</button>
          </div>
        </Card>
      )}
      <Card title="Steps">
        <ul className="timeline">{q.events.map((e) => <li key={e.id}><strong>{STATUS[e.toStatus]?.[0] ?? e.toStatus}</strong> · {e.byName} · {fmtDateTime(e.at)}{e.note && <div className="muted">{e.note}</div>}</li>)}</ul>
      </Card>
      <History type="site_query" id={q.id} />
    </Page>
  );
}
