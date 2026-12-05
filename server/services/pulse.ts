/**
 * Version 3.1 — the project pulse: how fast the team responds, and what happened lately.
 *
 * Transparency for site and office: answer times for site queries, drawing receipts and actions
 * over the last 30 days, measured against the PROPOSED targets in COORDINATION_RULES (A-49 to A-51),
 * and a short feed of recent coordination events. Only coordination records and site reports are
 * used, which everyone on the project may see; no prices or costs. See A-59.
 */
import { and, desc, eq, gte, isNotNull, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DbOrTx } from "../db/client.js";
import { actions, companies, drawingDistributions, drawingRevisions, drawings, meetings, siteQueries, siteReports, users } from "../db/schema.js";
import { type Actor, requirePerm, requireProject } from "../auth/actor.js";
import { addDays, businessToday } from "../lib/dates.js";
import { workdaysBetween } from "../lib/workdays.js";
import { COORDINATION_RULES } from "./coordination.js";

export const PULSE_RULES = { windowDays: 30, activityDays: 14, activityLimit: 12 };

const dayOf = (t: Date | string) => businessToday(new Date(t));
const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : null);
const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

export interface ActivityEvent { at: string; who: string; verb: string; number: string; title: string; path: string; kind: "query" | "drawing" | "action" | "meeting" | "site_report" }

export async function projectPulse(db: DbOrTx, actor: Actor, projectId: string) {
  requirePerm(actor, "project.view");
  requireProject(actor, projectId, "Project");
  const today = businessToday();
  const since = new Date(`${addDays(today, -PULSE_RULES.windowDays)}T00:00:00+04:00`);
  const feedSince = new Date(`${addDays(today, -PULSE_RULES.activityDays)}T00:00:00+04:00`);

  // Site queries answered in the window: working days from raised to answered, and answered by the due date.
  const answered = await db.select().from(siteQueries)
    .where(and(eq(siteQueries.projectId, projectId), isNotNull(siteQueries.answeredAt), gte(siteQueries.answeredAt, since)));
  const qDays = answered.map((q) => workdaysBetween(dayOf(q.createdAt), dayOf(q.answeredAt!)));
  const qOnTime = answered.filter((q) => dayOf(q.answeredAt!) <= q.dueDate).length;

  // Drawing receipts confirmed in the window, and those still waiting.
  const dist = await db.select({ d: drawingDistributions }).from(drawingDistributions)
    .innerJoin(drawingRevisions, eq(drawingRevisions.id, drawingDistributions.revisionId)).innerJoin(drawings, eq(drawings.id, drawingRevisions.drawingId))
    .where(and(eq(drawings.projectId, projectId), gte(drawingDistributions.sentAt, since)));
  const confirmed = dist.filter((x) => x.d.acknowledgedAt);
  const dOnTime = confirmed.filter((x) => dayOf(x.d.acknowledgedAt!) <= x.d.dueDate).length;

  // Actions closed in the window.
  const done = await db.select().from(actions)
    .where(and(eq(actions.projectId, projectId), eq(actions.status, "done"), gte(actions.closedAt, since)));
  const aOnTime = done.filter((a) => dayOf(a.closedAt!) <= a.dueDate).length;
  const openActions = await db.select({ id: actions.id, dueDate: actions.dueDate }).from(actions).where(and(eq(actions.projectId, projectId), eq(actions.status, "open")));

  return {
    today,
    windowDays: PULSE_RULES.windowDays,
    queries: { answered: answered.length, avgWorkdays: avg(qDays), onTimePct: pct(qOnTime, answered.length), targetWorkdays: COORDINATION_RULES.queryDueWorkdays },
    drawings: { sent: dist.length, confirmed: confirmed.length, waiting: dist.length - confirmed.length, onTimePct: pct(dOnTime, confirmed.length), targetWorkdays: COORDINATION_RULES.drawingAckWorkdays },
    actions: { closed: done.length, onTimePct: pct(aOnTime, done.length), open: openActions.length, late: openActions.filter((a) => a.dueDate < today).length },
    activity: await activity(db, projectId, feedSince),
  };
}

/** Recent coordination events, newest first, from the records' own timestamps. */
async function activity(db: DbOrTx, projectId: string, since: Date): Promise<ActivityEvent[]> {
  const raiser = alias(users, "raiser");
  const answerer = alias(users, "answerer");
  const out: ActivityEvent[] = [];
  const iso = (t: Date) => t.toISOString();

  const qs = await db.select({ q: siteQueries, raiser: raiser.fullName, answerer: answerer.fullName }).from(siteQueries)
    .innerJoin(raiser, eq(raiser.id, siteQueries.raisedBy)).leftJoin(answerer, eq(answerer.id, siteQueries.answeredBy))
    .where(and(eq(siteQueries.projectId, projectId), or(gte(siteQueries.createdAt, since), gte(siteQueries.answeredAt, since), gte(siteQueries.closedAt, since))));
  for (const { q, raiser: r, answerer: a } of qs) {
    const base = { number: q.number, title: q.subject, path: `/queries/${q.id}`, kind: "query" as const };
    if (q.createdAt >= since) out.push({ ...base, at: iso(q.createdAt), who: r, verb: q.priority === "urgent" ? "raised an urgent site query" : "raised a site query" });
    if (q.answeredAt && q.answeredAt >= since) out.push({ ...base, at: iso(q.answeredAt), who: a ?? "", verb: "answered" });
    if (q.closedAt && q.closedAt >= since && q.status === "closed") out.push({ ...base, at: iso(q.closedAt), who: r, verb: "closed" });
  }
  const sender = alias(users, "sender");
  const acker = alias(users, "acker");
  const ds = await db.select({ d: drawingDistributions, number: drawings.number, title: drawings.title, drawingId: drawings.id, revision: drawingRevisions.revision, sender: sender.fullName, acker: acker.fullName, company: companies.name })
    .from(drawingDistributions).innerJoin(drawingRevisions, eq(drawingRevisions.id, drawingDistributions.revisionId)).innerJoin(drawings, eq(drawings.id, drawingRevisions.drawingId))
    .innerJoin(sender, eq(sender.id, drawingDistributions.sentBy)).leftJoin(acker, eq(acker.id, drawingDistributions.acknowledgedBy)).leftJoin(companies, eq(companies.id, drawingDistributions.recipientCompanyId))
    .where(and(eq(drawings.projectId, projectId), or(gte(drawingDistributions.sentAt, since), gte(drawingDistributions.acknowledgedAt, since))));
  const sends = new Map<string, { at: Date; who: string; n: number; number: string; title: string; drawingId: string }>();
  for (const x of ds) {
    const label = `${x.number} rev ${x.revision}`;
    if (x.d.sentAt >= since) {
      const key = `${x.d.revisionId}:${x.d.sentBy}:${dayOf(x.d.sentAt)}`;
      const s = sends.get(key) ?? { at: x.d.sentAt, who: x.sender, n: 0, number: label, title: x.title, drawingId: x.drawingId };
      s.n++; if (x.d.sentAt > s.at) s.at = x.d.sentAt;
      sends.set(key, s);
    }
    if (x.d.acknowledgedAt && x.d.acknowledgedAt >= since) {
      out.push({ at: iso(x.d.acknowledgedAt), who: x.d.recipientCompanyId ? `${x.acker ?? ""} for ${x.company ?? "a company"}` : x.acker ?? "", verb: "confirmed receipt of", number: label, title: x.title, path: `/drawings/${x.drawingId}`, kind: "drawing" });
    }
  }
  for (const s of sends.values()) out.push({ at: iso(s.at), who: s.who, verb: `sent to ${s.n} ${s.n === 1 ? "recipient" : "recipients"}`, number: s.number, title: s.title, path: `/drawings/${s.drawingId}`, kind: "drawing" });

  const closer = alias(users, "closer");
  for (const x of await db.select({ a: actions, who: closer.fullName }).from(actions).innerJoin(closer, eq(closer.id, actions.closedBy))
    .where(and(eq(actions.projectId, projectId), eq(actions.status, "done"), gte(actions.closedAt, since))).orderBy(desc(actions.closedAt)).limit(20)) {
    out.push({ at: iso(x.a.closedAt!), who: x.who, verb: "completed", number: x.a.number, title: x.a.title, path: `/actions/${x.a.id}`, kind: "action" });
  }
  const issuer = alias(users, "issuer");
  for (const x of await db.select({ m: meetings, who: issuer.fullName }).from(meetings).innerJoin(issuer, eq(issuer.id, meetings.issuedBy))
    .where(and(eq(meetings.projectId, projectId), eq(meetings.status, "issued"), gte(meetings.issuedAt, since))).orderBy(desc(meetings.issuedAt)).limit(20)) {
    out.push({ at: iso(x.m.issuedAt!), who: x.who, verb: "issued minutes", number: x.m.number, title: x.m.title, path: `/meetings/${x.m.id}`, kind: "meeting" });
  }
  const author = alias(users, "author");
  for (const x of await db.select({ r: siteReports, who: author.fullName }).from(siteReports).innerJoin(author, eq(author.id, siteReports.createdBy))
    .where(and(eq(siteReports.projectId, projectId), isNotNull(siteReports.submittedAt), gte(siteReports.submittedAt, since))).orderBy(desc(siteReports.submittedAt)).limit(20)) {
    out.push({ at: iso(x.r.submittedAt!), who: x.who, verb: "submitted the daily report for", number: x.r.reportDate, title: x.r.workDone.split("\n")[0].slice(0, 120), path: `/site-reports/${x.r.id}`, kind: "site_report" });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, PULSE_RULES.activityLimit);
}
