/**
 * Search box (version 3 interface): finds projects and documents by number or words in the title, only
 * in projects the person can see and only document types their role may open.
 */
import { and, desc, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import type { DbOrTx } from "../db/client.js";
import { actions, drawings, materialRequests, meetings, projects, purchaseOrders, rfis, siteQueries, submittals } from "../db/schema.js";
import { type Actor, can, projectScope } from "../auth/actor.js";

export interface SearchHit { kind: string; id: string; number: string; title: string; projectId: string | null; projectCode: string | null; path: string }

export async function search(db: DbOrTx, actor: Actor, q: string): Promise<SearchHit[]> {
  const term = q.trim();
  if (term.length < 2 || !can(actor, "project.view")) return [];
  const like = `%${term.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const scope = projectScope(actor);
  const inScope = (col: Parameters<typeof inArray>[0]) => (scope ? (scope.length ? inArray(col, scope) : sql`false`) : undefined);
  const codes = new Map((await db.select({ id: projects.id, code: projects.code }).from(projects)).map((p) => [p.id, p.code]));
  const hits: SearchHit[] = [];
  const take = async <T extends { id: string; projectId: string }>(kind: string, rows: Promise<T[]>, num: (r: T) => string, title: (r: T) => string, path: (r: T) => string) => {
    for (const r of await rows) hits.push({ kind, id: r.id, number: num(r), title: title(r), projectId: r.projectId, projectCode: codes.get(r.projectId) ?? null, path: path(r) });
  };
  const words = (a: SQL | undefined, b: SQL | undefined) => and(a, b);

  for (const p of await db.select().from(projects).where(and(inScope(projects.id), or(ilike(projects.code, like), ilike(projects.name, like)))).limit(5)) {
    hits.push({ kind: "project", id: p.id, number: p.code, title: p.name, projectId: p.id, projectCode: p.code, path: `/p/${p.id}` });
  }
  await take("site_query", db.select().from(siteQueries).where(words(inScope(siteQueries.projectId), or(ilike(siteQueries.number, like), ilike(siteQueries.subject, like)))).orderBy(desc(siteQueries.createdAt)).limit(6),
    (r) => r.number, (r) => r.subject, (r) => `/queries/${r.id}`);
  await take("action", db.select().from(actions).where(words(inScope(actions.projectId), or(ilike(actions.number, like), ilike(actions.title, like)))).orderBy(desc(actions.createdAt)).limit(6),
    (r) => r.number, (r) => r.title, (r) => `/actions/${r.id}`);
  await take("meeting", db.select().from(meetings).where(words(inScope(meetings.projectId), or(ilike(meetings.number, like), ilike(meetings.title, like)))).orderBy(desc(meetings.meetingDate)).limit(4),
    (r) => r.number, (r) => r.title, (r) => `/meetings/${r.id}`);
  await take("drawing", db.select().from(drawings).where(words(inScope(drawings.projectId), or(ilike(drawings.number, like), ilike(drawings.title, like)))).limit(6),
    (r) => r.number, (r) => r.title, (r) => `/drawings/${r.id}`);
  if (can(actor, "rfi.view")) await take("rfi", db.select().from(rfis).where(words(inScope(rfis.projectId), or(ilike(rfis.number, like), ilike(rfis.subject, like)))).orderBy(desc(rfis.createdAt)).limit(6),
    (r) => r.number, (r) => r.subject, (r) => `/rfis/${r.id}`);
  if (can(actor, "submittal.view")) await take("submittal", db.select().from(submittals).where(words(inScope(submittals.projectId), or(ilike(submittals.number, like), ilike(submittals.title, like)))).limit(6),
    (r) => r.number, (r) => r.title, (r) => `/submittals/${r.id}`);
  if (can(actor, "mr.view")) await take("material_request", db.select().from(materialRequests).where(words(inScope(materialRequests.projectId), or(ilike(materialRequests.number, like), ilike(materialRequests.purpose, like)))).limit(4),
    (r) => r.number, (r) => r.purpose ?? "Material request", (r) => `/material-requests/${r.id}`);
  if (can(actor, "po.view")) await take("purchase_order", db.select().from(purchaseOrders).where(words(inScope(purchaseOrders.projectId), ilike(purchaseOrders.number, like))).limit(4),
    (r) => r.number, () => "Purchase order", (r) => `/purchase-orders/${r.id}`);
  return hits.slice(0, 30);
}
