import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useApp } from "./ui";
import { pickProject } from "./files";

/** The project a page shows: ?project= in the link, else the top-bar project; follows later top-bar changes. */
export function usePageProject() {
  const { ref, projectId: selected } = useApp();
  const [search] = useSearchParams();
  const [projectId, setProjectId] = useState(search.get("project") ?? pickProject(selected, ref.projects));
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (selected) setProjectId(selected);
  }, [selected]);
  return [projectId, setProjectId] as const;
}

export function ProjectPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { ref } = useApp();
  return (
    <div className="filters">
      <select aria-label="Project" value={value} onChange={(e) => onChange(e.target.value)}>
        {ref.projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
      </select>
    </div>
  );
}
