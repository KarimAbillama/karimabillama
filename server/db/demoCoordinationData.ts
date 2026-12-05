/**
 * SYNTHETIC version 2 demo data (site queries, meetings, actions, drawing distribution), shared by the
 * demo seed and the clickable preview. Days are offsets from today; people are the demo users' emails.
 */

/** A tiny valid one-page PDF with a few lines of text, used as a demo drawing (latin1 string of bytes). */
export function demoPdf(lines: string[]): string {
  const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`).replace(/[^\x20-\x7e]/g, "-");
  const text = lines.map((l, i) => `BT /F1 ${i === 0 ? 28 : 14} Tf 60 ${520 - i * 40} Td (${esc(l)}) Tj ET`).join("\n");
  const stream = `0.2 0.3 0.5 RG 4 w 30 30 782 535 re S\n${text}`;
  const len = (x: string) => x.length;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${len(stream)} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(len(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = len(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return out;
}

export const drawingPdfLines = (number: string, rev: string, title: string) => [`${number}  rev ${rev}`, title, "DEMO DRAWING - synthetic, not for construction", "EDGE SCM clickable demo"];

type Who = string; // demo user email, or "company:<code>"
export interface DemoQuery { project: string; by: Who; to: Who; discipline: string; subject: string; question: string; location?: string; blocked?: string; priority?: "urgent" | "normal";
  raisedDay: number; dueDay: number; answer?: { by: Who; text: string; day: number }; closed?: { day: number } }
export interface DemoMeeting { project: string; by: Who; type: "progress" | "coordination" | "client"; title: string; day: number; attendees: string; minutes: string; issued: boolean;
  actions: { title: string; owner: Who; dueDay: number; priority?: "urgent"; done?: { by: Who; note?: string; day: number } }[] }
export interface DemoDistribution { project: string; drawing: string; title: string; discipline: string; revision: string; issuedDay: number; by: Who; to: Who[]; confirmed: Who[]; newDrawing?: boolean }

export const DEMO_DISTRIBUTIONS: DemoDistribution[] = [
  { project: "DEMO-101", drawing: "ARC-L03-202", title: "Level 3 reflected ceiling plan", discipline: "architectural", revision: "D", issuedDay: -1, by: "dc@demo.edge.test", newDrawing: true,
    to: ["engineer.marina@demo.edge.test", "foreman.marina@demo.edge.test", "company:SC-DEMO-01"], confirmed: ["foreman.marina@demo.edge.test"] },
  { project: "DEMO-102", drawing: "LND-101", title: "Hardscape and planting layout", discipline: "landscape", revision: "3", issuedDay: -4, by: "dc@demo.edge.test", newDrawing: false,
    to: ["engineer.villa@demo.edge.test", "company:SC-DEMO-03"], confirmed: [] },
];

export const DEMO_QUERIES: DemoQuery[] = [
  { project: "DEMO-101", by: "engineer.marina@demo.edge.test", to: "pm.marina@demo.edge.test", discipline: "mechanical", priority: "urgent", raisedDay: -3, dueDay: -2,
    subject: "Sprinkler main clashes with supply duct at grid C/4, level 4", question: "The 100 mm sprinkler main and the 600x400 duct are at the same level between C/4 and C/5. Which one moves? Mark-up attached.",
    location: "Level 4, grid C/4 to C/5", blocked: "Ceiling closing, level 4" },
  { project: "DEMO-101", by: "engineer.marina@demo.edge.test", to: "dc@demo.edge.test", discipline: "architectural", raisedDay: -4, dueDay: -1,
    subject: "Lobby floor: tile per ARC-L02-201 rev C or the interior design pack?", question: "Rev C shows porcelain 600x600; the ID pack shows marble. Which do we set out?",
    location: "Level 1 lobby", answer: { by: "dc@demo.edge.test", day: -2, text: "Build to ARC-L02-201 rev C (porcelain). The ID pack is not issued for construction. RFI already raised on the marble option." } },
  { project: "DEMO-101", by: "foreman.marina@demo.edge.test", to: "company:SC-DEMO-01", discipline: "mechanical", raisedDay: 0, dueDay: 2,
    subject: "Sleeve positions for level 5 slab pour", question: "We pour level 5 on Thursday. Send the sleeve positions for the risers in grid B.", location: "Level 5, grid B" },
  { project: "DEMO-101", by: "engineer.marina@demo.edge.test", to: "pm.marina@demo.edge.test", discipline: "structural", raisedDay: -9, dueDay: -6,
    subject: "Core drill through beam B3-07?", question: "Can we core 150 mm through beam B3-07 for the drain?", location: "Level 3",
    answer: { by: "pm.marina@demo.edge.test", day: -8, text: "No. Reroute the drain below the beam; detail agreed with the structural engineer." }, closed: { day: -7 } },
  { project: "DEMO-102", by: "engineer.villa@demo.edge.test", to: "pm.villa@demo.edge.test", discipline: "landscape", priority: "urgent", raisedDay: -5, dueDay: -3,
    subject: "Pool coping stone: which sample was approved?", question: "Two samples are on site (honed and flamed). Which one do we order?", location: "Pool", blocked: "Pool coping installation" },
];

export const DEMO_MEETINGS: DemoMeeting[] = [
  { project: "DEMO-101", by: "pm.marina@demo.edge.test", type: "coordination", title: "Weekly MEP coordination #11", day: -7, issued: true,
    attendees: "Demo PM Marina, Demo Site Engineer Marina, Demo Document Controller, Al Noor Electromechanical (Demo)",
    minutes: "1. Level 4 ceiling: duct and sprinkler main clash at C/4. MEP to revise the duct shop drawing.\n2. Level 3 RCP rev D to be issued to subcontractors this week.\n3. Level 5 sleeves to be confirmed before the pour.",
    actions: [
      { title: "Submit revised duct shop drawing for level 4", owner: "company:SC-DEMO-01", dueDay: -2, priority: "urgent" },
      { title: "Mark up the sprinkler reroute on the level 4 drawing", owner: "engineer.marina@demo.edge.test", dueDay: -1, done: { by: "engineer.marina@demo.edge.test", day: -1 } },
      { title: "Issue ARC-L03-202 rev D to site and subcontractors", owner: "dc@demo.edge.test", dueDay: -4, done: { by: "dc@demo.edge.test", day: -5 } },
    ] },
  { project: "DEMO-101", by: "pm.marina@demo.edge.test", type: "progress", title: "Weekly progress meeting #18", day: -2, issued: true,
    attendees: "Demo PM Marina, Demo Planning Engineer, Demo Site Engineer Marina, Demo Quantity Surveyor",
    minutes: "1. Programme: 8 points behind, mainly blockwork L21-30 and ceilings L1-10.\n2. Recovery: second blockwork gang from Monday.\n3. Lobby finish: confirm with the client before ordering.",
    actions: [
      { title: "Confirm lobby floor finish with the client", owner: "pm.marina@demo.edge.test", dueDay: 3 },
      { title: "Update the 2-week look-ahead for blockwork L21-30", owner: "planner@demo.edge.test", dueDay: 1 },
      { title: "Daily photo record of level 4 ceiling until closed", owner: "engineer.marina@demo.edge.test", dueDay: 5 },
    ] },
  { project: "DEMO-101", by: "pm.marina@demo.edge.test", type: "client", title: "Client meeting: finishes", day: 0, issued: false,
    attendees: "Client representative (Demo), Demo PM Marina", minutes: "1. Lobby finish discussed; client to confirm porcelain by Thursday.", actions: [] },
  { project: "DEMO-102", by: "pm.villa@demo.edge.test", type: "coordination", title: "Landscape coordination #4", day: -3, issued: true,
    attendees: "Demo PM Villa, Demo Site Engineer Villa, Desert Rose Landscaping (Demo)",
    minutes: "1. Irrigation shop drawing rev 2 outstanding.\n2. Coping stone sample decision needed from the consultant.",
    actions: [
      { title: "Irrigation shop drawing rev 2", owner: "company:SC-DEMO-03", dueDay: -5, priority: "urgent" },
      { title: "Chase the consultant on the coping RFI", owner: "pm.villa@demo.edge.test", dueDay: 1 },
    ] },
];
