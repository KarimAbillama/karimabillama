/**
 * Version 3 interface frame: a short sidebar (Today, Projects, All projects, company areas), a top bar
 * with search and "+ New", a bottom tab bar on phones, and a quick-jump search (Ctrl+K / ⌘K).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { get, post } from "./api";
import { useApp } from "./ui";

/** Initials in a coloured circle, for people and companies. */
export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  const initials = name.replace(/\(.*?\)/g, "").split(/\s+/).filter((w) => w && !/^demo$/i.test(w)).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";
  // Blue spectrum only: each name gets its own shade between sky blue and deep blue.
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 997;
  const hue = 195 + (h % 40);
  return <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.4, background: `hsl(${hue} 80% 92%)`, color: `hsl(${hue} 70% 30%)` }} aria-hidden>{initials}</span>;
}

const I = {
  today: "M12 3v2m0 14v2M5 12H3m18 0h-2M6.3 6.3 4.9 4.9m14.2 14.2-1.4-1.4M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z",
  projects: "M3 7h7l2 2h9v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7Zm0 0V5a1 1 0 0 1 1-1h5l2 2",
  overview: "M4 20V10m6 10V4m6 16v-7m4 7H2",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm10 17-5-5",
  plus: "M12 5v14M5 12h14",
  me: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9a7 7 0 0 1 14 0",
  approvals: "M9 12l2 2 4-4M5 4h14v16H5z",
  box: "M3 7l9-4 9 4-9 4-9-4Zm0 0v10l9 4 9-4V7",
  admin: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.4 7.4 0 0 0-2-1.2L14.5 3h-4l-.4 2.6a7.4 7.4 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.4 7.4 0 0 0 2 1.2l.4 2.6h4l.4-2.6a7.4 7.4 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z",
};
export const Icon = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);

/** The project the person is working in (from /p/:id/...), for "+ New" defaults. */
export function useWorkspaceProject() {
  const { pathname } = useLocation();
  const m = /^\/p\/([^/]+)/.exec(pathname);
  return m ? m[1] : null;
}

interface NewItem { label: string; hint: string; to: string; show: boolean }
function useNewItems(): NewItem[] {
  const { can } = useApp();
  const pid = useWorkspaceProject();
  const q = pid ? `?project=${pid}` : "";
  return [
    { label: "Site query", hint: "Ask the office or a subcontractor, with photos", to: `/queries/new${q}`, show: can("query.raise") },
    { label: "Daily site report", hint: "Manpower, work done, delays, safety", to: `/site-reports/new${q}`, show: can("sitereport.create") },
    { label: "Action", hint: "Something someone must do by a date", to: `/actions/new${q}`, show: can("action.create") },
    { label: "Minutes of meeting", hint: "Points agreed and actions with owners", to: `/meetings/new${q}`, show: can("meeting.manage") },
    { label: "RFI to the consultant", hint: "A formal request for information", to: `/rfis/new${q}`, show: can("rfi.create") },
    { label: "Material request", hint: "Materials needed on site", to: `/material-requests/new${q}`, show: can("mr.create") },
    { label: "Drawing", hint: "Register a drawing and send it to people", to: `/drawings/new${q}`, show: can("drawing.manage") },
    { label: "Submittal", hint: "Shop drawing, material, sample or mock-up", to: `/submittals/new${q}`, show: can("submittal.manage") },
  ].filter((x) => x.show);
}

function NewMenu() {
  const items = useNewItems();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  if (!items.length) return null;
  return (
    <div className="new-menu" ref={ref}>
      <button className="btn primary" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Icon d={I.plus} size={16} /> New</button>
      {open && (
        <div className="menu" role="menu">
          {items.map((i) => <Link key={i.label} role="menuitem" to={i.to} onClick={() => setOpen(false)}><strong>{i.label}</strong><span>{i.hint}</span></Link>)}
        </div>
      )}
    </div>
  );
}

/** Bottom sheet with the same choices, for the ＋ in the phone tab bar. */
function NewSheet({ onClose }: { onClose: () => void }) {
  const items = useNewItems();
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="menu" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <h2>Create</h2>
        {items.map((i) => <Link key={i.label} role="menuitem" to={i.to} onClick={onClose}><strong>{i.label}</strong><span>{i.hint}</span></Link>)}
      </div>
    </div>
  );
}

interface Hit { kind: string; id: string; number: string; title: string; projectCode: string | null; path: string }
const KIND: Record<string, string> = {
  project: "Project", site_query: "Site query", action: "Action", meeting: "Minutes", drawing: "Drawing", rfi: "RFI", submittal: "Submittal",
  material_request: "Material request", purchase_order: "Purchase order", page: "Go to",
};

/** Quick jump: pages, projects and documents by number or title. */
function SearchPalette({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const { ref, can } = useApp();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [sel, setSel] = useState(0);
  const pages = useMemo(() => [
    { kind: "page", id: "today", number: "Today", title: "What is waiting on you", projectCode: null, path: "/" },
    { kind: "page", id: "projects", number: "Projects", title: "All your projects", projectCode: null, path: "/projects" },
    ...(can("report.view") ? [{ kind: "page", id: "overview", number: "Company overview", title: "Every project rated red / amber / green", projectCode: null, path: "/overview" }] : []),
    ...(can("mr.approve") || can("po.approve") ? [{ kind: "page", id: "approvals", number: "Approvals", title: "Requests and orders waiting for you", projectCode: null, path: "/approvals" }] : []),
    { kind: "page", id: "account", number: "My account", title: "Password, two-step sign-in, alerts", projectCode: null, path: "/account" },
  ], [can]);
  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) { setHits([]); return; }
    const timer = setTimeout(() => { get<Hit[]>(`/api/search?q=${encodeURIComponent(t)}`).then(setHits).catch(() => setHits([])); }, 150);
    return () => clearTimeout(timer);
  }, [q]);
  const t = q.trim().toLowerCase();
  const local = [...pages, ...ref.projects.map((p) => ({ kind: "project", id: p.id, number: p.code, title: p.name, projectCode: p.code, path: `/p/${p.id}` }))]
    .filter((x) => !t || `${x.number} ${x.title}`.toLowerCase().includes(t));
  const all = [...local, ...hits.filter((h) => !local.some((l) => l.path === h.path))].slice(0, 30);
  const go = (h: Hit | undefined) => { if (h) { navigate(h.path); onClose(); } };
  return (
    <div className="palette-backdrop" onClick={onClose}>
      <div className="palette" role="dialog" aria-label="Search" onClick={(e) => e.stopPropagation()}>
        <div className="palette-input"><Icon d={I.search} /><input autoFocus placeholder="Search projects, drawings, queries, RFIs, numbers…" value={q}
          onChange={(e) => { setQ(e.target.value); setSel(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(all.length - 1, s + 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
            if (e.key === "Enter") go(all[sel]);
            if (e.key === "Escape") onClose();
          }} /><kbd>Esc</kbd></div>
        <ul className="palette-list">
          {all.map((h, i) => (
            <li key={`${h.kind}-${h.id}`} className={i === sel ? "on" : ""} onMouseEnter={() => setSel(i)} onClick={() => go(h)}>
              <span className="pk">{KIND[h.kind] ?? h.kind}</span><strong>{h.number}</strong><span className="pt">{h.title}</span>{h.projectCode && h.kind !== "project" && <span className="tag">{h.projectCode}</span>}
            </li>
          ))}
          {t.length >= 2 && !all.length && <li className="muted">Nothing found for "{q}".</li>}
        </ul>
      </div>
    </div>
  );
}

export function Shell({ children, onLogout, overviewFirst }: { children: ReactNode; onLogout: () => void; overviewFirst: boolean }) {
  const { me, ref, can } = useApp();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [searching, setSearching] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    get<{ daysLate: number }[]>("/api/my-items").then((x) => setWaiting(x.length)).catch(() => undefined);
  }, [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearching(true); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const signOut = async () => { await post("/api/auth/logout"); onLogout(); navigate("/"); };
  const company: [string, string, boolean][] = [
    ["/approvals", "Approvals", can("mr.approve") || can("po.approve")],
    ["/purchase-orders", "Purchase orders", can("po.view") && (can("po.create") || can("po.approve"))],
    ["/stock", "Stock & warehouse", can("stock.view") && (can("stock.issue") || can("stock.transfer") || can("po.create"))],
    ["/transfers", "Transfers", can("stock.transfer")],
    ["/report", "Materials report", can("report.view") && can("cost.view")],
    ["/admin/users", "Users", can("admin.users")],
    ["/admin/audit", "Audit trail", can("audit.view")],
  ];
  const myProjects = ref.projects.slice(0, 12);
  return (
    <div className="app">
      <aside className="side">
        <Link to="/" className="logo"><span className="logo-mark">E</span><span>EDGE <b>SCM</b></span></Link>
        <button className="side-search" onClick={() => setSearching(true)}><Icon d={I.search} size={16} /> Search<kbd>Ctrl K</kbd></button>
        <nav>
          <NavLink to={overviewFirst ? "/today" : "/"} end className="nav"><Icon d={I.today} /> Today{waiting > 0 && <span className="count">{waiting}</span>}</NavLink>
          {can("report.view") && <NavLink to={overviewFirst ? "/" : "/overview"} end className="nav"><Icon d={I.overview} /> Company overview</NavLink>}
          <NavLink to="/projects" className="nav"><Icon d={I.projects} /> Projects</NavLink>
          <div className="side-projects">
            {myProjects.map((p) => <NavLink key={p.id} to={`/p/${p.id}`} className="nav sub" title={p.name}><span className="dot-code">{p.code}</span> {p.name.replace(/\s*\(Demo\)\s*$/, "").split(" — ")[0]}</NavLink>)}
          </div>
          {company.some((c) => c[2]) && <div className="side-group">Company</div>}
          {company.filter((c) => c[2]).map(([to, label]) => <NavLink key={to} to={to} className="nav">{to === "/approvals" ? <Icon d={I.approvals} /> : to.startsWith("/admin") ? <Icon d={I.admin} /> : <Icon d={I.box} />} {label}</NavLink>)}
        </nav>
        <div className="side-me">
          <NavLink to="/account" className="me-link"><Avatar name={me.fullName} size={30} /><span><strong>{me.fullName}</strong><small>{me.roles.map((r) => r.replace(/_/g, " ")).join(", ")}</small></span></NavLink>
          <button className="btn ghost small" onClick={signOut}>Sign out</button>
        </div>
      </aside>
      <div className="main-col">
        <header className="top">
          <button className="top-search" onClick={() => setSearching(true)}><Icon d={I.search} size={16} /><span>Search projects, drawings, queries…</span><kbd>Ctrl K</kbd></button>
          <Link to="/" className="top-logo"><span className="logo-mark">E</span> EDGE</Link>
          <div className="top-right"><NewMenu /></div>
        </header>
        <main>{children}</main>
      </div>
      <nav className="tabbar" aria-label="Main">
        <NavLink to={overviewFirst ? "/today" : "/"} end><Icon d={I.today} /><span>Today</span>{waiting > 0 && <i className="count">{waiting}</i>}</NavLink>
        <NavLink to="/projects"><Icon d={I.projects} /><span>Projects</span></NavLink>
        <button className="tab-new" aria-label="Create" onClick={() => setSheet(true)}><Icon d={I.plus} size={22} /></button>
        <button onClick={() => setSearching(true)}><Icon d={I.search} /><span>Search</span></button>
        <NavLink to="/account"><Icon d={I.me} /><span>Me</span></NavLink>
      </nav>
      {searching && <SearchPalette onClose={() => setSearching(false)} />}
      {sheet && <NewSheet onClose={() => setSheet(false)} />}
    </div>
  );
}
