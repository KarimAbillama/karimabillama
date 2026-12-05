/**
 * Version 2 — coordination between design, site and office.
 *
 *  - Files: drawings and photos stored on EDGE's server, visible to people on the project.
 *  - Drawing distribution: each issued revision is sent to named people, who confirm receipt (A-49).
 *  - Site queries: one owner, a due date in working days, answered here, escalated to an RFI if the
 *    consultant must answer (A-50).
 *  - Meetings and actions: minutes locked once issued; every action has one owner and a due date (A-51).
 *  - The coordination board: every open item on a project, grouped by who holds it, late first (A-52).
 * Every operation checks the permission and the project scope; out-of-scope records read as not found.
 */
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DB, DbOrTx } from "../db/client.js";
import {
  actions, companies, drawingDistributions, drawingRevisions, drawings, fileLinks, files, meetings, projectMembers, projects, rfis, roles, siteQueries,
  siteQueryEvents, submittalRevisions, submittals, userRoles, users, type MeetingType, type QueryStatus,
} from "../db/schema.js";
import { type Actor, can, canAccessProject, projectScope, requirePerm, requireProject } from "../auth/actor.js";
import { audit } from "../lib/audit.js";
import { addDays, businessToday, daysBetween } from "../lib/dates.js";
import { conflict, forbidden, notFound, rule } from "../lib/errors.js";
import { cleanName, inspect, store } from "../lib/fileStore.js";
import { nextDocNumber } from "../lib/numbering.js";
import { addWorkdays } from "../lib/workdays.js";
import { notifyUser, type DigestItem } from "./notify.js";
import { createRfi, rfiState } from "./rfis.js";
import { DISCIPLINES, submittalState } from "./submittals.js";

/** PROPOSED (A-49, A-50, A-52). */
export const COORDINATION_RULES = { drawingAckWorkdays: 2, queryDueWorkdays: { urgent: 1, normal: 3 }, boardRedDaysLate: 5 };
export const MEETING_TYPES = ["progress", "coordination", "design", "safety", "client", "subcontractor", "other"] as const;
export { DISCIPLINES };

type Owner = { userId?: string | null; companyId?: string | null };

// ───────────── who may be given work on a project ─────────────

/** People who can open the project (members, or company-wide roles). */
export async function projectPeople(db: DbOrTx, projectId: string) {
  const members = await db.select({ id: users.id }).from(projectMembers).innerJoin(users, eq(users.id, projectMembers.userId)).where(and(eq(projectMembers.projectId, projectId), eq(users.isActive, true)));
  const wide = await db.selectDistinct({ id: users.id }).from(userRoles).innerJoin(roles, eq(roles.id, userRoles.roleId)).innerJoin(users, eq(users.id, userRoles.userId))
    .where(and(eq(roles.allProjects, true), eq(users.isActive, true)));
  const ids = [...new Set([...members, ...wide].map((x) => x.id))];
  return ids.length ? db.select({ id: users.id, fullName: users.fullName, jobTitle: users.jobTitle, phone: users.phone }).from(users).where(inArray(users.id, ids)).orderBy(asc(users.fullName)) : [];
}

async function checkOwner(db: DbOrTx, projectId: string, o: Owner, what: string) {
  if (!!o.userId === !!o.companyId) throw rule("OWNER_REQUIRED", `Choose one ${what}: a person or a company.`);
  if (o.userId && !(await projectPeople(db, projectId)).some((p) => p.id === o.userId)) throw rule("OWNER_NOT_ON_PROJECT", `The chosen person is not on this project.`);
  if (o.companyId) {
    const [c] = await db.select().from(companies).where(eq(companies.id, o.companyId));
    if (!c || !c.isActive) throw rule("UNKNOWN_COMPANY", "Unknown company.");
  }
}

// ───────────── files ─────────────

export async function uploadFile(db: DB, actor: Actor, input: { projectId: string; name: string; data: Buffer }) {
  requirePerm(actor, "project.view");
  requireProject(actor, input.projectId, "Project");
  const name = cleanName(input.name);
  const check = inspect(name, input.data);
  if (!check.ok) throw rule("FILE_REJECTED", check.message);
  const { sha256, storageKey } = store(input.data);
  const [f] = await db.insert(files).values({ projectId: input.projectId, sha256, originalName: name, mime: check.mime, sizeBytes: input.data.length, storageKey, uploadedBy: actor.userId }).returning();
  return { id: f.id, name: f.originalName, mime: f.mime, sizeBytes: f.sizeBytes };
}

export async function fileForDownload(db: DbOrTx, actor: Actor, id: string) {
  requirePerm(actor, "project.view");
  const [f] = await db.select().from(files).where(eq(files.id, id));
  if (!f || !f.projectId || !canAccessProject(actor, f.projectId)) throw notFound("File");
  return f;
}

async function attach(tx: DbOrTx, actor: Actor, projectId: string, fileIds: string[] | undefined, entityType: string, entityId: string) {
  if (!fileIds?.length) return;
  const rows = await tx.select().from(files).where(inArray(files.id, fileIds));
  if (rows.length !== new Set(fileIds).size || rows.some((f) => f.projectId !== projectId)) throw rule("FILE_NOT_ON_PROJECT", "A file does not belong to this project.");
  await tx.insert(fileLinks).values(rows.map((f) => ({ fileId: f.id, entityType, entityId, createdBy: actor.userId }))).onConflictDoNothing();
}

export async function filesOf(db: DbOrTx, entityType: string, entityIds: string[]) {
  if (!entityIds.length) return [];
  return db.select({ entityId: fileLinks.entityId, id: files.id, name: files.originalName, mime: files.mime, sizeBytes: files.sizeBytes, uploadedAt: files.uploadedAt })
    .from(fileLinks).innerJoin(files, eq(files.id, fileLinks.fileId)).where(and(eq(fileLinks.entityType, entityType), inArray(fileLinks.entityId, entityIds))).orderBy(asc(files.uploadedAt));
}

// ───────────── drawing distribution and receipts ─────────────

export async function distributeRevision(db: DB, actor: Actor, revisionId: string, input: { userIds?: string[]; companies?: { companyId: string; contactName?: string | null }[]; dueDate?: string | null }) {
  requirePerm(actor, "drawing.manage");
  const [r] = await db.select({ r: drawingRevisions, d: drawings }).from(drawingRevisions).innerJoin(drawings, eq(drawings.id, drawingRevisions.drawingId)).where(eq(drawingRevisions.id, revisionId));
  if (!r) throw notFound("Drawing revision");
  requireProject(actor, r.d.projectId, "Drawing revision");
  const userIds = [...new Set(input.userIds ?? [])];
  const comps = input.companies ?? [];
  if (!userIds.length && !comps.length) throw rule("NO_RECIPIENTS", "Choose at least one person or company to send the drawing to.");
  const people = await projectPeople(db, r.d.projectId);
  for (const u of userIds) if (!people.some((p) => p.id === u)) throw rule("OWNER_NOT_ON_PROJECT", "A chosen person is not on this project.");
  const due = input.dueDate ?? addWorkdays(businessToday(), COORDINATION_RULES.drawingAckWorkdays);
  return db.transaction(async (tx) => {
    const existing = await tx.select().from(drawingDistributions).where(eq(drawingDistributions.revisionId, revisionId));
    const newUsers = userIds.filter((u) => !existing.some((e) => e.recipientUserId === u));
    const newComps = comps.filter((c) => !existing.some((e) => e.recipientCompanyId === c.companyId));
    for (const c of newComps) await checkOwner(tx, r.d.projectId, { companyId: c.companyId }, "recipient");
    const rows = [
      ...newUsers.map((u) => ({ revisionId, recipientUserId: u, dueDate: due, sentBy: actor.userId })),
      ...newComps.map((c) => ({ revisionId, recipientCompanyId: c.companyId, recipientName: c.contactName ?? null, dueDate: due, sentBy: actor.userId })),
    ];
    if (rows.length) await tx.insert(drawingDistributions).values(rows);
    for (const u of newUsers) {
      await notifyUser(tx, u, `New drawing ${r.d.number} rev ${r.r.revision}: confirm you received it`, [
        `${r.d.number} ${r.d.title}, revision ${r.r.revision} (${r.r.purpose.replace(/_/g, " ")}) was issued to you.`,
        `Withdraw older copies from site and confirm receipt by ${due}.`,
      ], `/drawings/${r.d.id}`, "drawing_distribution");
    }
    await audit(tx, actor, "drawing.distributed", "drawing", r.d.id, r.d.projectId, { revision: r.r.revision, people: newUsers.length, companies: newComps.length });
    return { sent: rows.length, alreadySent: userIds.length + comps.length - rows.length };
  });
}

/** Confirms receipt: the recipient for themselves, or someone with coordination rights for a company. */
export async function acknowledgeDistribution(db: DB, actor: Actor, id: string, input: { note?: string | null }) {
  const [x] = await db.select({ dd: drawingDistributions, projectId: drawings.projectId, drawingId: drawings.id }).from(drawingDistributions)
    .innerJoin(drawingRevisions, eq(drawingRevisions.id, drawingDistributions.revisionId)).innerJoin(drawings, eq(drawings.id, drawingRevisions.drawingId))
    .where(eq(drawingDistributions.id, id));
  if (!x) throw notFound("Drawing distribution");
  requireProject(actor, x.projectId, "Drawing distribution");
  if (x.dd.acknowledgedAt) throw rule("ALREADY_CONFIRMED", "Receipt was already confirmed.");
  if (x.dd.recipientUserId) {
    if (x.dd.recipientUserId !== actor.userId) throw forbidden("Only the person it was sent to can confirm receipt.");
  } else {
    if (!can(actor, "coordination.manage") && !can(actor, "drawing.manage")) throw forbidden();
    if (!input.note?.trim()) throw rule("NOTE_REQUIRED", "Say how the company confirmed receipt (e.g. \"email from their engineer, 3 Dec\").");
  }
  await db.transaction(async (tx) => {
    await tx.update(drawingDistributions).set({ acknowledgedAt: new Date(), acknowledgedBy: actor.userId, ackNote: input.note?.trim() || null }).where(eq(drawingDistributions.id, id));
    await audit(tx, actor, "drawing.receipt_confirmed", "drawing", x.drawingId, x.projectId, { distributionId: id });
  });
  return { ok: true };
}

const recipientUser = alias(users, "recipient_user");
const ackUser = alias(users, "ack_user");

export async function distributionsFor(db: DbOrTx, revisionIds: string[]) {
  if (!revisionIds.length) return [];
  return db.select({
    id: drawingDistributions.id, revisionId: drawingDistributions.revisionId, recipientUserId: drawingDistributions.recipientUserId, recipientCompanyId: drawingDistributions.recipientCompanyId,
    recipientName: drawingDistributions.recipientName, userName: recipientUser.fullName, companyName: companies.name, dueDate: drawingDistributions.dueDate, sentAt: drawingDistributions.sentAt,
    acknowledgedAt: drawingDistributions.acknowledgedAt, acknowledgedByName: ackUser.fullName, ackNote: drawingDistributions.ackNote,
  }).from(drawingDistributions).leftJoin(recipientUser, eq(recipientUser.id, drawingDistributions.recipientUserId)).leftJoin(companies, eq(companies.id, drawingDistributions.recipientCompanyId))
    .leftJoin(ackUser, eq(ackUser.id, drawingDistributions.acknowledgedBy)).where(inArray(drawingDistributions.revisionId, revisionIds)).orderBy(asc(drawingDistributions.sentAt));
}

/** The set to build from on a project: newest for-construction revision of each drawing, with my receipt. */
export async function currentDrawings(db: DbOrTx, actor: Actor, projectId: string) {
  requirePerm(actor, "project.view");
  requireProject(actor, projectId, "Project");
  const ds = await db.select().from(drawings).where(eq(drawings.projectId, projectId)).orderBy(asc(drawings.discipline), asc(drawings.number));
  const revs = ds.length ? await db.select().from(drawingRevisions).where(inArray(drawingRevisions.drawingId, ds.map((d) => d.id))) : [];
  const today = businessToday();
  const out = [];
  for (const d of ds) {
    const mine = revs.filter((r) => r.drawingId === d.id && r.purpose === "for_construction").sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.recordedAt.getTime() - a.recordedAt.getTime());
    const cur = mine[0];
    if (!cur) continue;
    out.push({ drawingId: d.id, number: d.number, title: d.title, discipline: d.discipline, revisionId: cur.id, revision: cur.revision, issueDate: cur.issueDate, fileId: cur.fileId, fileRef: cur.fileRef,
      supersedes: mine[1]?.revision ?? null, isNew: daysBetween(cur.issueDate, today) <= 7 });
  }
  const dist = await distributionsFor(db, out.map((o) => o.revisionId));
  return out.map((o) => {
    const myD = dist.find((x) => x.revisionId === o.revisionId && x.recipientUserId === actor.userId);
    return { ...o, myReceipt: myD ? { id: myD.id, dueDate: myD.dueDate, acknowledgedAt: myD.acknowledgedAt } : null,
      receipts: { sent: dist.filter((x) => x.revisionId === o.revisionId).length, confirmed: dist.filter((x) => x.revisionId === o.revisionId && x.acknowledgedAt).length } };
  });
}

// ───────────── site queries ─────────────

export interface QueryInput {
  projectId: string; discipline: string; subject: string; question: string; location?: string | null; blockedActivity?: string | null;
  priority?: "normal" | "urgent"; assigneeUserId?: string | null; assigneeCompanyId?: string | null; dueDate?: string | null; fileIds?: string[];
}

async function queryEvent(tx: DbOrTx, actor: Actor, queryId: string, from: QueryStatus | null, to: QueryStatus, note?: string | null) {
  await tx.insert(siteQueryEvents).values({ queryId, fromStatus: from, toStatus: to, note: note ?? null, userId: actor.userId });
}

export async function createQuery(db: DB, actor: Actor, input: QueryInput) {
  requirePerm(actor, "query.raise");
  requireProject(actor, input.projectId, "Project");
  if (!input.subject.trim() || !input.question.trim()) throw rule("REQUIRED", "Enter the subject and the question.");
  const priority = input.priority ?? "normal";
  const today = businessToday();
  const due = input.dueDate ?? addWorkdays(today, COORDINATION_RULES.queryDueWorkdays[priority]);
  if (due < today) throw rule("PAST_DUE", "The due date cannot be in the past.");
  return db.transaction(async (tx) => {
    await checkOwner(tx, input.projectId, { userId: input.assigneeUserId, companyId: input.assigneeCompanyId }, "person to answer");
    const number = await nextDocNumber(tx, "SQ");
    const [q] = await tx.insert(siteQueries).values({
      number, projectId: input.projectId, discipline: input.discipline, subject: input.subject.trim(), question: input.question.trim(), location: input.location ?? null,
      blockedActivity: input.blockedActivity ?? null, priority, assigneeUserId: input.assigneeUserId ?? null, assigneeCompanyId: input.assigneeCompanyId ?? null, dueDate: due, raisedBy: actor.userId,
    }).returning();
    await queryEvent(tx, actor, q.id, null, "open");
    await attach(tx, actor, q.projectId, input.fileIds, "site_query", q.id);
    await notifyUser(tx, q.assigneeUserId, `${priority === "urgent" ? "URGENT site query" : "Site query"} ${number}: ${q.subject}`,
      [`${actor.fullName} asks:`, q.question, ...(q.blockedActivity ? [`Holding up: ${q.blockedActivity}`] : []), `Please answer by ${due}.`], `/queries/${q.id}`, "query_assigned");
    await audit(tx, actor, "query.raised", "site_query", q.id, q.projectId, { number, priority, due });
    return q;
  });
}

async function loadQuery(db: DbOrTx, actor: Actor, id: string) {
  const [q] = await db.select().from(siteQueries).where(eq(siteQueries.id, id));
  if (!q) throw notFound("Query");
  requireProject(actor, q.projectId, "Query");
  return q;
}
const isAssignee = (a: Actor, q: typeof siteQueries.$inferSelect) => q.assigneeUserId === a.userId;
const manages = (a: Actor) => can(a, "coordination.manage");

async function moveQuery(tx: DbOrTx, actor: Actor, q: typeof siteQueries.$inferSelect, to: QueryStatus, set: Partial<typeof siteQueries.$inferInsert>, note?: string | null, version?: number) {
  if (version !== undefined && version !== q.version) throw conflict("Someone else changed this query. Reload and try again.");
  const [u] = await tx.update(siteQueries).set({ ...set, status: to, version: q.version + 1, updatedAt: new Date() })
    .where(and(eq(siteQueries.id, q.id), eq(siteQueries.version, q.version))).returning();
  if (!u) throw conflict("Someone else changed this query. Reload and try again.");
  await queryEvent(tx, actor, q.id, q.status, to, note);
  await audit(tx, actor, `query.${to}`, "site_query", q.id, q.projectId, { number: q.number, note: note ?? null });
  return u;
}

export async function answerQuery(db: DB, actor: Actor, id: string, input: { answer: string; fileIds?: string[]; version?: number }) {
  const q = await loadQuery(db, actor, id);
  if (!isAssignee(actor, q) && !manages(actor)) throw forbidden("Only the person the query is addressed to (or the PM / document controller) can answer it.");
  if (q.status !== "open") throw rule("INVALID_STATE", "Only an open query can be answered.");
  if (!input.answer.trim()) throw rule("REQUIRED", "Write the answer.");
  return db.transaction(async (tx) => {
    const u = await moveQuery(tx, actor, q, "answered", { answer: input.answer.trim(), answeredBy: actor.userId, answeredAt: new Date() }, null, input.version);
    await attach(tx, actor, q.projectId, input.fileIds, "site_query_answer", q.id);
    await notifyUser(tx, q.raisedBy, `Answer to ${q.number}: ${q.subject}`, [`${actor.fullName} answered:`, input.answer.trim(), "Close it if it settles the question, or send it back."], `/queries/${q.id}`, "query_answered");
    return u;
  });
}

export async function closeQuery(db: DB, actor: Actor, id: string, input: { note?: string | null }) {
  const q = await loadQuery(db, actor, id);
  if (q.raisedBy !== actor.userId && !manages(actor)) throw forbidden("Only the person who raised it (or the PM / document controller) can close it.");
  if (q.status !== "answered") throw rule("INVALID_STATE", "Only an answered query can be closed.");
  return db.transaction((tx) => moveQuery(tx, actor, q, "closed", { closedAt: new Date() }, input.note));
}

/** The answer does not settle it: back to the same person with a reason and a new due date. */
export async function returnQuery(db: DB, actor: Actor, id: string, input: { note: string }) {
  const q = await loadQuery(db, actor, id);
  if (q.raisedBy !== actor.userId && !manages(actor)) throw forbidden();
  if (q.status !== "answered") throw rule("INVALID_STATE", "Only an answered query can be sent back.");
  if (!input.note?.trim()) throw rule("NOTE_REQUIRED", "Say what is still unclear.");
  const due = addWorkdays(businessToday(), COORDINATION_RULES.queryDueWorkdays[q.priority]);
  return db.transaction(async (tx) => {
    const u = await moveQuery(tx, actor, q, "open", { dueDate: due, answer: null, answeredBy: null, answeredAt: null }, input.note);
    await notifyUser(tx, q.assigneeUserId, `${q.number} sent back: ${q.subject}`, [`${actor.fullName}: ${input.note.trim()}`, `Previous answer: ${q.answer ?? ""}`, `New due date: ${due}.`], `/queries/${q.id}`, "query_returned");
    return u;
  });
}

export async function reassignQuery(db: DB, actor: Actor, id: string, input: Owner & { dueDate?: string | null; note: string }) {
  const q = await loadQuery(db, actor, id);
  if (!manages(actor)) throw forbidden();
  if (q.status !== "open") throw rule("INVALID_STATE", "Only an open query can be reassigned.");
  if (!input.note?.trim()) throw rule("NOTE_REQUIRED", "Say why it is being reassigned.");
  return db.transaction(async (tx) => {
    await checkOwner(tx, q.projectId, input, "person to answer");
    const u = await moveQuery(tx, actor, q, "open", { assigneeUserId: input.userId ?? null, assigneeCompanyId: input.companyId ?? null, dueDate: input.dueDate ?? q.dueDate }, `Reassigned: ${input.note.trim()}`);
    await notifyUser(tx, input.userId, `Site query ${q.number} passed to you: ${q.subject}`, [q.question, `Due ${u.dueDate}.`], `/queries/${q.id}`, "query_assigned");
    return u;
  });
}

/** The consultant must answer: creates a draft RFI with the same content and links the two. */
export async function escalateQuery(db: DB, actor: Actor, id: string) {
  const q = await loadQuery(db, actor, id);
  if (!manages(actor)) throw forbidden();
  requirePerm(actor, "rfi.create");
  if (q.status !== "open" && q.status !== "answered") throw rule("INVALID_STATE", "Only an open or answered query can be turned into an RFI.");
  return db.transaction(async (tx) => {
    const created = await createRfi(tx as unknown as DB, actor, {
      projectId: q.projectId, discipline: q.discipline, subject: q.subject, question: `${q.question}\n\n(From site query ${q.number}.)`, location: q.location, blockedActivity: q.blockedActivity,
      priority: q.priority === "urgent" ? "urgent" : "normal",
    });
    const rfiId = created.id;
    await moveQuery(tx, actor, q, "escalated", { rfiId, closedAt: new Date() }, "Sent to the consultant as an RFI");
    return { rfiId };
  });
}

export async function cancelQuery(db: DB, actor: Actor, id: string, input: { reason: string }) {
  const q = await loadQuery(db, actor, id);
  if (q.raisedBy !== actor.userId && !manages(actor)) throw forbidden();
  if (!["open", "answered"].includes(q.status)) throw rule("INVALID_STATE", "This query is already finished.");
  if (!input.reason?.trim()) throw rule("NOTE_REQUIRED", "Give a reason.");
  return db.transaction((tx) => moveQuery(tx, actor, q, "cancelled", { closedAt: new Date() }, input.reason));
}

export function queryState(q: { status: QueryStatus; dueDate: string; assigneeUserId: string | null; assigneeCompanyId: string | null; raisedBy: string }, today = businessToday()) {
  const waitingOn = q.status === "open" ? "assignee" : q.status === "answered" ? "raiser" : null;
  const daysLate = q.status === "open" ? Math.max(0, daysBetween(q.dueDate, today)) : 0;
  return { waitingOn, daysLate, late: daysLate > 0 };
}

const raiser = alias(users, "raiser");
const assigneeU = alias(users, "assignee_u");
const answerer = alias(users, "answerer");

async function queryRows(db: DbOrTx, where: ReturnType<typeof and>) {
  const rows = await db.select({ q: siteQueries, projectCode: projects.code, raisedByName: raiser.fullName, assigneeName: assigneeU.fullName, assigneeCompanyName: companies.name, answeredByName: answerer.fullName, rfiNumber: rfis.number })
    .from(siteQueries).innerJoin(projects, eq(projects.id, siteQueries.projectId)).innerJoin(raiser, eq(raiser.id, siteQueries.raisedBy))
    .leftJoin(assigneeU, eq(assigneeU.id, siteQueries.assigneeUserId)).leftJoin(companies, eq(companies.id, siteQueries.assigneeCompanyId))
    .leftJoin(answerer, eq(answerer.id, siteQueries.answeredBy)).leftJoin(rfis, eq(rfis.id, siteQueries.rfiId))
    .where(where).orderBy(desc(siteQueries.createdAt));
  const today = businessToday();
  return rows.map((r) => ({ ...r.q, projectCode: r.projectCode, raisedByName: r.raisedByName, assigneeName: r.assigneeName ?? r.assigneeCompanyName, answeredByName: r.answeredByName, rfiNumber: r.rfiNumber, ...queryState(r.q, today) }));
}

const scopeWhere = (actor: Actor, col: typeof siteQueries.projectId | typeof actions.projectId | typeof meetings.projectId) => {
  const s = projectScope(actor);
  return s ? (s.length ? inArray(col, s) : sql`false`) : undefined;
};

export async function listQueries(db: DbOrTx, actor: Actor, f: { projectId?: string; status?: string; mine?: boolean }) {
  requirePerm(actor, "project.view");
  if (f.projectId) requireProject(actor, f.projectId, "Project");
  return queryRows(db, and(scopeWhere(actor, siteQueries.projectId), f.projectId ? eq(siteQueries.projectId, f.projectId) : undefined,
    f.status === "active" ? inArray(siteQueries.status, ["open", "answered"]) : f.status ? eq(siteQueries.status, f.status as QueryStatus) : undefined,
    f.mine ? or(eq(siteQueries.assigneeUserId, actor.userId), eq(siteQueries.raisedBy, actor.userId)) : undefined));
}

export async function getQuery(db: DbOrTx, actor: Actor, id: string) {
  requirePerm(actor, "project.view");
  await loadQuery(db, actor, id);
  const [q] = await queryRows(db, and(eq(siteQueries.id, id)));
  const events = await db.select({ e: siteQueryEvents, byName: users.fullName }).from(siteQueryEvents).innerJoin(users, eq(users.id, siteQueryEvents.userId)).where(eq(siteQueryEvents.queryId, id)).orderBy(asc(siteQueryEvents.id));
  return {
    ...q, events: events.map((x) => ({ ...x.e, byName: x.byName })),
    files: await filesOf(db, "site_query", [id]), answerFiles: await filesOf(db, "site_query_answer", [id]),
    can: { answer: q.status === "open" && (q.assigneeUserId === actor.userId || manages(actor)), close: q.status === "answered" && (q.raisedBy === actor.userId || manages(actor)),
      manage: manages(actor), escalate: manages(actor) && can(actor, "rfi.create") && ["open", "answered"].includes(q.status) },
  };
}

// ───────────── meetings and actions ─────────────

export interface ActionInput { projectId: string; meetingId?: string | null; title: string; details?: string | null; ownerUserId?: string | null; ownerCompanyId?: string | null; dueDate: string; priority?: "normal" | "urgent" }

async function insertAction(tx: DbOrTx, actor: Actor, input: ActionInput) {
  if (!input.title.trim()) throw rule("REQUIRED", "Describe the action.");
  await checkOwner(tx, input.projectId, { userId: input.ownerUserId, companyId: input.ownerCompanyId }, "owner");
  const number = await nextDocNumber(tx as Parameters<typeof nextDocNumber>[0], "ACT");
  const [a] = await tx.insert(actions).values({
    number, projectId: input.projectId, meetingId: input.meetingId ?? null, title: input.title.trim(), details: input.details ?? null, ownerUserId: input.ownerUserId ?? null,
    ownerCompanyId: input.ownerCompanyId ?? null, dueDate: input.dueDate, priority: input.priority ?? "normal", createdBy: actor.userId,
  }).returning();
  await notifyUser(tx, a.ownerUserId, `Action ${number} for you: ${a.title}`, [`From ${actor.fullName}.`, ...(a.details ? [a.details] : []), `Due ${a.dueDate}.`], `/actions/${a.id}`, "action_assigned");
  await audit(tx, actor, "action.created", "action", a.id, a.projectId, { number, due: a.dueDate, meetingId: a.meetingId });
  return a;
}

export async function createAction(db: DB, actor: Actor, input: ActionInput) {
  if (input.meetingId) requirePerm(actor, "meeting.manage"); else requirePerm(actor, "action.create");
  requireProject(actor, input.projectId, "Project");
  if (input.meetingId) {
    const [m] = await db.select().from(meetings).where(eq(meetings.id, input.meetingId));
    if (!m || m.projectId !== input.projectId) throw notFound("Meeting");
  }
  return db.transaction((tx) => insertAction(tx, actor, input));
}

async function loadAction(db: DbOrTx, actor: Actor, id: string) {
  const [a] = await db.select().from(actions).where(eq(actions.id, id));
  if (!a) throw notFound("Action");
  requireProject(actor, a.projectId, "Action");
  return a;
}

export async function completeAction(db: DB, actor: Actor, id: string, input: { note?: string | null; fileIds?: string[] }) {
  const a = await loadAction(db, actor, id);
  if (a.status !== "open") throw rule("INVALID_STATE", "This action is already finished.");
  const own = a.ownerUserId === actor.userId;
  if (!own && a.createdBy !== actor.userId && !manages(actor)) throw forbidden("Only the owner, the person who raised it, or the PM / document controller can close it.");
  if (!own && !input.note?.trim()) throw rule("NOTE_REQUIRED", "Say how it was done (you are not its owner).");
  return db.transaction(async (tx) => {
    const [u] = await tx.update(actions).set({ status: "done", closeNote: input.note?.trim() || null, closedAt: new Date(), closedBy: actor.userId, version: a.version + 1 }).where(and(eq(actions.id, id), eq(actions.version, a.version))).returning();
    if (!u) throw conflict("Someone else changed this action. Reload and try again.");
    await attach(tx, actor, a.projectId, input.fileIds, "action", id);
    if (a.createdBy !== actor.userId) await notifyUser(tx, a.createdBy, `Done: ${a.number} ${a.title}`, [`${actor.fullName} closed it.`, ...(input.note ? [input.note] : [])], `/actions/${id}`, "action_done");
    await audit(tx, actor, "action.done", "action", id, a.projectId, { number: a.number });
    return u;
  });
}

export async function updateAction(db: DB, actor: Actor, id: string, input: { dueDate?: string; ownerUserId?: string | null; ownerCompanyId?: string | null; note: string; version?: number }) {
  const a = await loadAction(db, actor, id);
  if (a.status !== "open") throw rule("INVALID_STATE", "Only an open action can be changed.");
  if (a.createdBy !== actor.userId && !manages(actor)) throw forbidden();
  if (!input.note?.trim()) throw rule("NOTE_REQUIRED", "Say why the date or owner changes.");
  if (input.version !== undefined && input.version !== a.version) throw conflict("Someone else changed this action. Reload and try again.");
  const owner = input.ownerUserId !== undefined || input.ownerCompanyId !== undefined ? { userId: input.ownerUserId ?? null, companyId: input.ownerCompanyId ?? null } : null;
  return db.transaction(async (tx) => {
    if (owner) await checkOwner(tx, a.projectId, owner, "owner");
    const [u] = await tx.update(actions).set({ dueDate: input.dueDate ?? a.dueDate, ...(owner ? { ownerUserId: owner.userId, ownerCompanyId: owner.companyId } : {}), version: a.version + 1 })
      .where(and(eq(actions.id, id), eq(actions.version, a.version))).returning();
    if (!u) throw conflict("Someone else changed this action. Reload and try again.");
    if (owner?.userId && owner.userId !== a.ownerUserId) await notifyUser(tx, owner.userId, `Action ${a.number} passed to you: ${a.title}`, [`Due ${u.dueDate}.`, input.note], `/actions/${id}`, "action_assigned");
    await audit(tx, actor, "action.changed", "action", id, a.projectId, { from: { due: a.dueDate, owner: a.ownerUserId ?? a.ownerCompanyId }, to: { due: u.dueDate, owner: u.ownerUserId ?? u.ownerCompanyId }, note: input.note });
    return u;
  });
}

export async function cancelAction(db: DB, actor: Actor, id: string, input: { reason: string }) {
  const a = await loadAction(db, actor, id);
  if (a.status !== "open") throw rule("INVALID_STATE", "This action is already finished.");
  if (a.createdBy !== actor.userId && !manages(actor)) throw forbidden();
  if (!input.reason?.trim()) throw rule("NOTE_REQUIRED", "Give a reason.");
  await db.transaction(async (tx) => {
    await tx.update(actions).set({ status: "cancelled", closeNote: input.reason.trim(), closedAt: new Date(), closedBy: actor.userId, version: a.version + 1 }).where(eq(actions.id, id));
    await audit(tx, actor, "action.cancelled", "action", id, a.projectId, { number: a.number, reason: input.reason });
  });
  return { ok: true };
}

const owner = alias(users, "owner");
const creator = alias(users, "creator");
const closer = alias(users, "closer");

async function actionRows(db: DbOrTx, where: ReturnType<typeof and>) {
  const today = businessToday();
  const rows = await db.select({ a: actions, projectCode: projects.code, ownerName: owner.fullName, ownerCompanyName: companies.name, createdByName: creator.fullName, closedByName: closer.fullName, meetingNumber: meetings.number, meetingTitle: meetings.title })
    .from(actions).innerJoin(projects, eq(projects.id, actions.projectId)).leftJoin(owner, eq(owner.id, actions.ownerUserId)).leftJoin(companies, eq(companies.id, actions.ownerCompanyId))
    .innerJoin(creator, eq(creator.id, actions.createdBy)).leftJoin(closer, eq(closer.id, actions.closedBy)).leftJoin(meetings, eq(meetings.id, actions.meetingId))
    .where(where).orderBy(asc(actions.dueDate), asc(actions.number));
  return rows.map((r) => ({ ...r.a, projectCode: r.projectCode, ownerName: r.ownerName ?? r.ownerCompanyName, createdByName: r.createdByName, closedByName: r.closedByName, meetingNumber: r.meetingNumber, meetingTitle: r.meetingTitle,
    daysLate: r.a.status === "open" ? Math.max(0, daysBetween(r.a.dueDate, today)) : 0 }));
}

export async function listActions(db: DbOrTx, actor: Actor, f: { projectId?: string; status?: string; mine?: boolean; meetingId?: string }) {
  requirePerm(actor, "project.view");
  if (f.projectId) requireProject(actor, f.projectId, "Project");
  return actionRows(db, and(scopeWhere(actor, actions.projectId), f.projectId ? eq(actions.projectId, f.projectId) : undefined, f.meetingId ? eq(actions.meetingId, f.meetingId) : undefined,
    f.status ? eq(actions.status, f.status as "open") : undefined, f.mine ? eq(actions.ownerUserId, actor.userId) : undefined));
}

export async function getAction(db: DbOrTx, actor: Actor, id: string) {
  requirePerm(actor, "project.view");
  const a0 = await loadAction(db, actor, id);
  const [a] = await actionRows(db, and(eq(actions.id, id)));
  return { ...a, files: await filesOf(db, "action", [id]),
    can: { complete: a0.status === "open" && (a0.ownerUserId === actor.userId || a0.createdBy === actor.userId || manages(actor)), manage: a0.status === "open" && (a0.createdBy === actor.userId || manages(actor)) } };
}

export interface MeetingInput {
  projectId: string; type: MeetingType; title: string; meetingDate: string; location?: string | null; attendees?: string | null; minutes?: string; nextMeetingDate?: string | null;
  actions?: Omit<ActionInput, "projectId" | "meetingId">[];
}

export async function createMeeting(db: DB, actor: Actor, input: MeetingInput) {
  requirePerm(actor, "meeting.manage");
  requireProject(actor, input.projectId, "Project");
  if (!input.title.trim()) throw rule("REQUIRED", "Give the meeting a title.");
  if (input.meetingDate > addDays(businessToday(), 60)) throw rule("INVALID_DATE", "Check the meeting date.");
  return db.transaction(async (tx) => {
    const number = await nextDocNumber(tx, "MOM");
    const [m] = await tx.insert(meetings).values({
      number, projectId: input.projectId, type: input.type, title: input.title.trim(), meetingDate: input.meetingDate, location: input.location ?? null, attendees: input.attendees ?? null,
      minutes: input.minutes ?? "", nextMeetingDate: input.nextMeetingDate ?? null, createdBy: actor.userId,
    }).returning();
    for (const a of input.actions ?? []) await insertAction(tx, actor, { ...a, projectId: input.projectId, meetingId: m.id });
    await audit(tx, actor, "meeting.created", "meeting", m.id, m.projectId, { number, actions: input.actions?.length ?? 0 });
    return m;
  });
}

export async function updateMeeting(db: DB, actor: Actor, id: string, input: Omit<MeetingInput, "projectId" | "actions"> & { version: number }) {
  requirePerm(actor, "meeting.manage");
  const [m] = await db.select().from(meetings).where(eq(meetings.id, id));
  if (!m) throw notFound("Meeting");
  requireProject(actor, m.projectId, "Meeting");
  if (m.status === "issued") throw rule("ISSUED", "Issued minutes cannot be changed. Record follow-ups as actions or in the next meeting.");
  if (input.version !== m.version) throw conflict("Someone else changed these minutes. Reload and try again.");
  const [u] = await db.update(meetings).set({ type: input.type, title: input.title.trim(), meetingDate: input.meetingDate, location: input.location ?? null, attendees: input.attendees ?? null,
    minutes: input.minutes ?? "", nextMeetingDate: input.nextMeetingDate ?? null, version: m.version + 1 }).where(and(eq(meetings.id, id), eq(meetings.version, m.version))).returning();
  if (!u) throw conflict("Someone else changed these minutes. Reload and try again.");
  return u;
}

export async function issueMeeting(db: DB, actor: Actor, id: string) {
  requirePerm(actor, "meeting.manage");
  const [m] = await db.select().from(meetings).where(eq(meetings.id, id));
  if (!m) throw notFound("Meeting");
  requireProject(actor, m.projectId, "Meeting");
  if (m.status === "issued") throw rule("ISSUED", "Already issued.");
  if (!m.minutes.trim()) throw rule("REQUIRED", "Write the minutes before issuing them.");
  await db.transaction(async (tx) => {
    await tx.update(meetings).set({ status: "issued", issuedAt: new Date(), issuedBy: actor.userId, version: m.version + 1 }).where(eq(meetings.id, id));
    await audit(tx, actor, "meeting.issued", "meeting", id, m.projectId, { number: m.number });
  });
  return { ok: true };
}

export async function listMeetings(db: DbOrTx, actor: Actor, f: { projectId?: string }) {
  requirePerm(actor, "project.view");
  if (f.projectId) requireProject(actor, f.projectId, "Project");
  const rows = await db.select({ m: meetings, projectCode: projects.code }).from(meetings).innerJoin(projects, eq(projects.id, meetings.projectId))
    .where(and(scopeWhere(actor, meetings.projectId), f.projectId ? eq(meetings.projectId, f.projectId) : undefined)).orderBy(desc(meetings.meetingDate), desc(meetings.number));
  const acts = rows.length ? await db.select({ meetingId: actions.meetingId, status: actions.status, dueDate: actions.dueDate }).from(actions).where(inArray(actions.meetingId, rows.map((r) => r.m.id))) : [];
  const today = businessToday();
  return rows.map((r) => {
    const mine = acts.filter((a) => a.meetingId === r.m.id);
    return { ...r.m, projectCode: r.projectCode, actionCount: mine.length, openActions: mine.filter((a) => a.status === "open").length, lateActions: mine.filter((a) => a.status === "open" && a.dueDate < today).length };
  });
}

export async function getMeeting(db: DbOrTx, actor: Actor, id: string) {
  requirePerm(actor, "project.view");
  const [r] = await db.select({ m: meetings, projectCode: projects.code, projectName: projects.name, createdByName: users.fullName }).from(meetings)
    .innerJoin(projects, eq(projects.id, meetings.projectId)).innerJoin(users, eq(users.id, meetings.createdBy)).where(eq(meetings.id, id));
  if (!r) throw notFound("Meeting");
  requireProject(actor, r.m.projectId, "Meeting");
  return { ...r.m, projectCode: r.projectCode, projectName: r.projectName, createdByName: r.createdByName, actions: await actionRows(db, and(eq(actions.meetingId, id))),
    can: { edit: r.m.status === "draft" && can(actor, "meeting.manage"), addActions: can(actor, "meeting.manage") } };
}

// ───────────── the coordination board ─────────────

export interface OpenItem {
  kind: "query" | "query_to_close" | "action" | "drawing_receipt" | "rfi" | "submittal";
  id: string; number: string; title: string; projectId: string; projectCode: string;
  owner: { kind: "user" | "company" | "consultant" | "edge"; id: string | null; name: string };
  dueDate: string | null; daysLate: number; priority: "normal" | "urgent"; path: string; blocking: string | null;
}

/** Everything open on the projects the actor can see, with who holds it now. */
export async function openItems(db: DbOrTx, actor: Actor, f: { projectId?: string } = {}): Promise<OpenItem[]> {
  requirePerm(actor, "project.view");
  if (f.projectId) requireProject(actor, f.projectId, "Project");
  const today = businessToday();
  const s = projectScope(actor);
  const inScope = (col: Parameters<typeof eq>[0]) => and(s ? (s.length ? inArray(col, s) : sql`false`) : undefined, f.projectId ? eq(col, f.projectId) : undefined);
  const late = (due: string | null) => (due ? Math.max(0, daysBetween(due, today)) : 0);
  const items: OpenItem[] = [];

  for (const q of await queryRows(db, and(inScope(siteQueries.projectId), inArray(siteQueries.status, ["open", "answered"])))) {
    if (q.status === "open") {
      items.push({ kind: "query", id: q.id, number: q.number, title: q.subject, projectId: q.projectId, projectCode: q.projectCode,
        owner: q.assigneeUserId ? { kind: "user", id: q.assigneeUserId, name: q.assigneeName ?? "" } : { kind: "company", id: q.assigneeCompanyId, name: q.assigneeName ?? "" },
        dueDate: q.dueDate, daysLate: late(q.dueDate), priority: q.priority, path: `/queries/${q.id}`, blocking: q.blockedActivity });
    } else {
      items.push({ kind: "query_to_close", id: q.id, number: q.number, title: `Answered — close or send back: ${q.subject}`, projectId: q.projectId, projectCode: q.projectCode,
        owner: { kind: "user", id: q.raisedBy, name: q.raisedByName }, dueDate: null, daysLate: 0, priority: "normal", path: `/queries/${q.id}`, blocking: q.blockedActivity });
    }
  }
  for (const a of await actionRows(db, and(inScope(actions.projectId), eq(actions.status, "open")))) {
    items.push({ kind: "action", id: a.id, number: a.number, title: a.title, projectId: a.projectId, projectCode: a.projectCode,
      owner: a.ownerUserId ? { kind: "user", id: a.ownerUserId, name: a.ownerName ?? "" } : { kind: "company", id: a.ownerCompanyId, name: a.ownerName ?? "" },
      dueDate: a.dueDate, daysLate: late(a.dueDate), priority: a.priority, path: `/actions/${a.id}`, blocking: null });
  }
  const dd = await db.select({ dd: drawingDistributions, number: drawings.number, title: drawings.title, drawingId: drawings.id, projectId: drawings.projectId, projectCode: projects.code, revision: drawingRevisions.revision,
    userName: users.fullName, companyName: companies.name })
    .from(drawingDistributions).innerJoin(drawingRevisions, eq(drawingRevisions.id, drawingDistributions.revisionId)).innerJoin(drawings, eq(drawings.id, drawingRevisions.drawingId))
    .innerJoin(projects, eq(projects.id, drawings.projectId)).leftJoin(users, eq(users.id, drawingDistributions.recipientUserId)).leftJoin(companies, eq(companies.id, drawingDistributions.recipientCompanyId))
    .where(and(inScope(drawings.projectId), isNull(drawingDistributions.acknowledgedAt)));
  for (const x of dd) {
    items.push({ kind: "drawing_receipt", id: x.dd.id, number: `${x.number} rev ${x.revision}`, title: `Confirm receipt: ${x.title}`, projectId: x.projectId, projectCode: x.projectCode,
      owner: x.dd.recipientUserId ? { kind: "user", id: x.dd.recipientUserId, name: x.userName ?? "" } : { kind: "company", id: x.dd.recipientCompanyId, name: `${x.companyName ?? ""}${x.dd.recipientName ? ` (${x.dd.recipientName})` : ""}` },
      dueDate: x.dd.dueDate, daysLate: late(x.dd.dueDate), priority: "normal", path: `/drawings/${x.drawingId}`, blocking: null });
  }
  if (can(actor, "rfi.view")) {
    const rs = await db.select({ r: rfis, projectCode: projects.code, consultant: companies.name, assigneeName: users.fullName }).from(rfis).innerJoin(projects, eq(projects.id, rfis.projectId))
      .leftJoin(companies, eq(companies.id, rfis.recipientCompanyId)).leftJoin(users, eq(users.id, rfis.assigneeId))
      .where(and(inScope(rfis.projectId), inArray(rfis.status, ["draft", "internal_review", "returned", "issued", "responded"])));
    for (const x of rs) {
      const st = rfiState(x.r, today);
      const toConsultant = st.ballInCourt === "consultant";
      items.push({ kind: "rfi", id: x.r.id, number: x.r.number, title: x.r.subject, projectId: x.r.projectId, projectCode: x.projectCode,
        owner: toConsultant ? { kind: "consultant", id: x.r.recipientCompanyId, name: x.consultant ?? "Consultant" } : x.r.assigneeId ? { kind: "user", id: x.r.assigneeId, name: x.assigneeName ?? "" } : { kind: "user", id: x.r.originatorId, name: "" },
        dueDate: toConsultant ? x.r.responseDueDate : null, daysLate: st.daysOverdue, priority: x.r.priority === "urgent" || x.r.priority === "high" ? "urgent" : "normal", path: `/rfis/${x.r.id}`, blocking: x.r.blockedActivity });
    }
  }
  if (can(actor, "submittal.view")) {
    const ss = await db.select({ s: submittals, projectCode: projects.code, consultant: companies.name }).from(submittals).innerJoin(projects, eq(projects.id, submittals.projectId))
      .leftJoin(companies, eq(companies.id, submittals.consultantId)).where(and(inScope(submittals.projectId), inArray(submittals.status, ["draft", "with_consultant", "revise_resubmit", "rejected"])));
    const revs = ss.length ? await db.select().from(submittalRevisions).where(inArray(submittalRevisions.submittalId, ss.map((x) => x.s.id))) : [];
    const subNames = new Map((ss.length ? await db.select({ id: companies.id, name: companies.name }).from(companies) : []).map((c) => [c.id, c.name]));
    for (const x of ss) {
      const st = submittalState(x.s, revs.find((r) => r.submittalId === x.s.id && r.revNo === x.s.currentRevision), today);
      const withC = st.ballInCourt === "consultant";
      items.push({ kind: "submittal", id: x.s.id, number: x.s.number, title: x.s.title, projectId: x.s.projectId, projectCode: x.projectCode,
        owner: withC ? { kind: "consultant", id: x.s.consultantId, name: x.consultant ?? "Consultant" } : x.s.subcontractorId ? { kind: "company", id: x.s.subcontractorId, name: subNames.get(x.s.subcontractorId) ?? "" } : { kind: "edge", id: null, name: "EDGE document control" },
        dueDate: withC ? st.dueDate : x.s.requiredBy, daysLate: withC ? st.daysOverdue : x.s.requiredBy ? late(x.s.requiredBy) : 0, priority: st.lateForSite ? "urgent" : "normal", path: `/submittals/${x.s.id}`, blocking: null });
    }
  }
  return items.sort((a, b) => b.daysLate - a.daysLate || (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));
}

/** The board: open items grouped by who holds them. */
export async function coordinationBoard(db: DbOrTx, actor: Actor, projectId: string) {
  const items = await openItems(db, actor, { projectId });
  const groups = new Map<string, { owner: OpenItem["owner"]; items: OpenItem[]; late: number; worst: number }>();
  for (const i of items) {
    const key = `${i.owner.kind}:${i.owner.id ?? i.owner.name}`;
    const g = groups.get(key) ?? { owner: i.owner, items: [], late: 0, worst: 0 };
    g.items.push(i);
    if (i.daysLate > 0) { g.late++; g.worst = Math.max(g.worst, i.daysLate); }
    groups.set(key, g);
  }
  const people = await projectPeople(db, projectId);
  return {
    totals: { open: items.length, late: items.filter((i) => i.daysLate > 0).length, blocking: items.filter((i) => i.blocking && i.daysLate > 0).length },
    groups: [...groups.values()].map((g) => ({ ...g, owner: { ...g.owner, phone: g.owner.kind === "user" ? people.find((p) => p.id === g.owner.id)?.phone ?? null : null } }))
      .sort((a, b) => b.worst - a.worst || b.items.length - a.items.length),
  };
}

/** What is waiting on me: my queries, actions, drawing receipts, RFIs, and answers to close. */
export async function myItems(db: DbOrTx, actor: Actor) {
  return (await openItems(db, actor)).filter((i) => i.owner.kind === "user" && i.owner.id === actor.userId);
}

export async function digestItemsFor(db: DB, userId: string): Promise<DigestItem[]> {
  const { loadActor } = await import("../auth/actor.js");
  const a = await loadActor(db, userId);
  if (!a || !can(a, "project.view")) return [];
  return (await myItems(db, a)).map((i) => ({ number: i.number, title: i.title, dueDate: i.dueDate, daysLate: i.daysLate, projectCode: i.projectCode, path: i.path }));
}

/** Coordination figures for the owner's overview (A-52). */
export function coordinationRag(items: OpenItem[]) {
  const late = items.filter((i) => i.daysLate > 0);
  const worst = Math.max(0, ...late.map((i) => i.daysLate));
  const rag = !items.length ? "green" : worst >= COORDINATION_RULES.boardRedDaysLate || late.some((i) => i.blocking) ? "red" : late.length ? "amber" : "green";
  return { open: items.length, late: late.length, worstDaysLate: worst, rag: rag as "red" | "amber" | "green" };
}
