/** Shared pieces for the version 2 coordination screens: files and photos, owner picker, WhatsApp, item lists. */
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ApiError, get } from "./api";
import { fmtDate, useApp } from "./ui";
import { Avatar } from "./shell";

export interface StoredFile { id: string; name: string; mime: string; sizeBytes: number }
export interface Person { id: string; fullName: string; jobTitle: string | null; phone: string | null }
export interface OpenItem {
  kind: "query" | "query_to_close" | "action" | "drawing_receipt" | "rfi" | "submittal"; id: string; number: string; title: string; projectId: string; projectCode: string;
  owner: { kind: "user" | "company" | "consultant" | "edge"; id: string | null; name: string; phone?: string | null }; dueDate: string | null; daysLate: number;
  priority: "normal" | "urgent"; path: string; blocking: string | null;
}
export const ITEM_LABEL: Record<OpenItem["kind"], string> = {
  query: "Site query", query_to_close: "Answer to close", action: "Action", drawing_receipt: "Drawing receipt", rfi: "RFI", submittal: "Submittal",
};

export const fileUrl = (id: string, download = false) =>
  (window as unknown as { __edgeFileUrl?: (id: string) => string | null }).__edgeFileUrl?.(id) ?? `/api/files/${id}${download ? "?download=1" : ""}`;

/** Photos from phones are made smaller (longest side 2000 px) before upload; other files go as they are. */
async function shrinkPhoto(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 600_000) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((res) => canvas.toBlob((b) => res(b ?? file), "image/jpeg", 0.82));
  } catch { return file; }
}

export async function uploadFile(projectId: string, file: File): Promise<StoredFile> {
  const body = await shrinkPhoto(file);
  const name = body === file ? file.name : file.name.replace(/\.(png|webp|jpeg)$/i, ".jpg");
  const res = await fetch(`/api/projects/${projectId}/files?name=${encodeURIComponent(name)}`, {
    method: "POST", credentials: "same-origin", headers: { "x-edge-csrf": "1", "content-type": "application/octet-stream" }, body,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? "ERROR", data?.error?.message ?? "Upload failed");
  return data as StoredFile;
}

/** Pick or photograph files; uploads them at once and reports the stored ids. */
export function Attachments({ projectId, value, onChange, label = "Photos / files", accept = "image/*,.pdf,.dwg,.dxf,.xlsx,.docx", camera = true }: {
  projectId: string; value: StoredFile[]; onChange: (f: StoredFile[]) => void; label?: string; accept?: string; camera?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const add = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true); setErr(null);
    try {
      const out = [...value];
      for (const f of Array.from(list)) out.push(await uploadFile(projectId, f));
      onChange(out);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="field">
      <span>{label}</span>
      <div className="attach-row">
        {camera && <label className="btn secondary small">📷 Take photo<input type="file" accept="image/*" capture="environment" hidden onChange={(e) => add(e.target.files)} /></label>}
        <label className="btn secondary small">Add file<input type="file" accept={accept} multiple hidden aria-label={label} onChange={(e) => add(e.target.files)} /></label>
        {busy && <span className="muted small">Uploading…</span>}
      </div>
      {err && <span className="error inline">{err}</span>}
      {value.length > 0 && <FileLinks files={value} onRemove={(id) => onChange(value.filter((f) => f.id !== id))} />}
    </div>
  );
}

export function FileLinks({ files, onRemove }: { files: StoredFile[]; onRemove?: (id: string) => void }) {
  if (!files.length) return null;
  return (
    <div className="file-links">
      {files.map((f) => (
        <span key={f.id} className="file-chip">
          {f.mime.startsWith("image/") ? <a href={fileUrl(f.id)} target="_blank" rel="noreferrer"><img src={fileUrl(f.id)} alt={f.name} /></a>
            : <a href={fileUrl(f.id)} target="_blank" rel="noreferrer">📄 {f.name}</a>}
          {onRemove && <button type="button" className="linklike" aria-label={`Remove ${f.name}`} onClick={() => onRemove(f.id)}>✕</button>}
        </span>
      ))}
    </div>
  );
}

export function useProjectPeople(projectId: string | null) {
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => { if (projectId) get<Person[]>(`/api/projects/${projectId}/people`).then(setPeople).catch(() => setPeople([])); }, [projectId]);
  return people;
}

/** One owner: a person on the project, or a subcontractor / consultant company. Value "u:<id>" or "c:<id>". */
export function OwnerSelect({ projectId, value, onChange, label = "Owner", companies = true }: { projectId: string; value: string; onChange: (v: string) => void; label?: string; companies?: boolean }) {
  const { ref } = useApp();
  const people = useProjectPeople(projectId);
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">— choose —</option>
      <optgroup label="People on this project">{people.map((p) => <option key={p.id} value={`u:${p.id}`}>{p.fullName}{p.jobTitle ? ` (${p.jobTitle})` : ""}</option>)}</optgroup>
      {companies && <optgroup label="Subcontractors and consultants">{ref.partners.map((c) => <option key={c.id} value={`c:${c.id}`}>{c.name}</option>)}</optgroup>}
    </select>
  );
}
export const ownerFields = (v: string, keys: [string, string] = ["ownerUserId", "ownerCompanyId"]) =>
  ({ [keys[0]]: v.startsWith("u:") ? v.slice(2) : null, [keys[1]]: v.startsWith("c:") ? v.slice(2) : null });

/** Opens WhatsApp with the message and a link filled in (no WhatsApp account needed in the system). */
export function WhatsAppButton({ text, path, phone, label = "Share on WhatsApp" }: { text: string; path: string; phone?: string | null; label?: string }) {
  const url = `${window.location.origin}${path}`;
  const to = phone ? phone.replace(/[^\d]/g, "") : "";
  const href = `https://wa.me/${to}?text=${encodeURIComponent(`${text}\n${url}`)}`;
  return <a className="btn secondary small whatsapp" href={href} target="_blank" rel="noreferrer">{label}</a>;
}

export function LateBadge({ daysLate, dueDate }: { daysLate: number; dueDate: string | null }) {
  if (daysLate > 0) return <span className="badge red">{daysLate} day{daysLate > 1 ? "s" : ""} late</span>;
  if (dueDate) return <span className="badge grey">due {fmtDate(dueDate)}</span>;
  return null;
}

export function ItemList({ items, showOwner = true, empty }: { items: OpenItem[]; showOwner?: boolean; empty: ReactNode }) {
  if (!items.length) return <div className="empty empty-ok">{empty}</div>;
  return (
    <ul className="action-list item-list">
      {items.map((i) => (
        <li key={`${i.kind}-${i.id}`} className={i.daysLate > 0 ? "overdue" : ""}>
          <Link to={i.path}>
            <div className="il-main">
              <div className="action-main">
                <span className="kind">{ITEM_LABEL[i.kind]}</span><span className="tag">{i.projectCode}</span>
                {i.priority === "urgent" && <span className="badge red">urgent</span>}
              </div>
              <div className="il-title"><strong>{i.number}</strong> <span>{i.title}</span></div>
              {i.blocking && <div className="muted small">Holding up: {i.blocking}</div>}
            </div>
            <div className="il-side">
              <LateBadge daysLate={i.daysLate} dueDate={i.dueDate} />
              {showOwner && i.owner.name && <span className="il-owner" title={i.owner.name}><Avatar name={i.owner.name} size={24} /><span>{i.owner.name.replace(/\s*\(Demo\)/, "")}</span></span>}
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
