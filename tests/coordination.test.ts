/** Version 2: files, drawing distribution with receipts, site queries, meetings and actions, the board, email, two-step sign-in. */
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { DB } from "../server/db/client.js";
import { actions, companies, emailOutbox, rfis, siteQueries } from "../server/db/schema.js";
import { buildApp, CSRF_HEADER } from "../server/app.js";
import { addDays, businessToday } from "../server/lib/dates.js";
import { addWorkdays } from "../server/lib/workdays.js";
import { totp, verifyTotp, hotp } from "../server/lib/totp.js";
import * as co from "../server/services/coordination.js";
import * as dwg from "../server/services/drawings.js";
import { overview } from "../server/services/overview.js";
import { queueDigests, sendPending } from "../server/services/notify.js";
import { fixtures, freshDb, PASSWORD, type Fx } from "./helpers.js";

process.env.FILES_DIR = mkdtempSync(path.join(os.tmpdir(), "edge-files-"));
let db: DB;
let fx: Fx;
let sub: { id: string };
const today = businessToday();
const PDF = Buffer.from("%PDF-1.4\n% demo drawing\n");

beforeAll(async () => {
  db = await freshDb();
  fx = await fixtures(db);
  [sub] = await db.insert(companies).values({ code: "SC-T", name: "Test MEP Subcontractor", isSubcontractor: true }).returning();
});

describe("files on EDGE's server", () => {
  it("accepts a real PDF, rejects a fake one and unknown types, and keeps files inside the project", async () => {
    const f = await co.uploadFile(db, fx.actors.engineerA, { projectId: fx.projA.id, name: "A-101 rev C.pdf", data: PDF });
    expect(f).toMatchObject({ name: "A-101 rev C.pdf", mime: "application/pdf", sizeBytes: PDF.length });
    await expect(co.uploadFile(db, fx.actors.engineerA, { projectId: fx.projA.id, name: "fake.pdf", data: Buffer.from("MZ not a pdf") })).rejects.toMatchObject({ code: "FILE_REJECTED" });
    await expect(co.uploadFile(db, fx.actors.engineerA, { projectId: fx.projA.id, name: "tool.exe", data: Buffer.from("MZ") })).rejects.toMatchObject({ code: "FILE_REJECTED" });
    await expect(co.uploadFile(db, fx.actors.engineerB, { projectId: fx.projA.id, name: "x.pdf", data: PDF })).rejects.toMatchObject({ status: 404 });
    await expect(co.fileForDownload(db, fx.actors.engineerB, f.id)).rejects.toMatchObject({ status: 404 });
    expect((await co.fileForDownload(db, fx.actors.pmA, f.id)).storageKey).toMatch(/^[0-9a-f]{2}\/[0-9a-f]{64}$/);
    await expect(db.execute(sql`update files set original_name = 'x'`)).rejects.toThrow();
  });
});

describe("drawing distribution and receipts", () => {
  let drawingId: string, revId: string;
  it("a revision with its PDF is sent to people and a company; each must confirm receipt", async () => {
    const pdf = await co.uploadFile(db, fx.actors.pmA, { projectId: fx.projA.id, name: "M-401 rev 1.pdf", data: PDF });
    const d = await dwg.createDrawing(db, fx.actors.pmA, { projectId: fx.projA.id, number: "M-401", title: "Level 4 HVAC", discipline: "mechanical",
      firstRevision: { revision: "1", issueDate: today, purpose: "for_construction", fileId: pdf.id } });
    drawingId = d.id;
    revId = (await dwg.getDrawing(db, fx.actors.pmA, d.id)).revisions[0].id;
    await expect(co.distributeRevision(db, fx.actors.engineerA, revId, { userIds: [fx.actors.engineerA.userId] })).rejects.toMatchObject({ status: 403 });
    await expect(co.distributeRevision(db, fx.actors.pmA, revId, { userIds: [fx.actors.engineerB.userId] })).rejects.toMatchObject({ code: "OWNER_NOT_ON_PROJECT" });
    const r = await co.distributeRevision(db, fx.actors.pmA, revId, { userIds: [fx.actors.engineerA.userId, fx.actors.foremanA.userId], companies: [{ companyId: sub.id, contactName: "Their site engineer" }] });
    expect(r).toEqual({ sent: 3, alreadySent: 0 });
    expect((await co.distributeRevision(db, fx.actors.pmA, revId, { userIds: [fx.actors.engineerA.userId] })).alreadySent).toBe(1);
    const mail = await db.select().from(emailOutbox).where(eq(emailOutbox.toEmail, "engineer.a@test.local"));
    expect(mail.map((m) => m.subject)).toEqual([expect.stringMatching(/New drawing M-401 rev 1: confirm you received it/)]);
  });

  it("only the recipient confirms for themselves; a company receipt needs a note and coordination rights", async () => {
    const d = await dwg.getDrawing(db, fx.actors.pmA, drawingId);
    const dist = d.revisions[0].distributions;
    const mine = dist.find((x) => x.recipientUserId === fx.actors.engineerA.userId)!;
    const company = dist.find((x) => x.recipientCompanyId === sub.id)!;
    await expect(co.acknowledgeDistribution(db, fx.actors.foremanA, mine.id, {})).rejects.toMatchObject({ status: 403 });
    await co.acknowledgeDistribution(db, fx.actors.engineerA, mine.id, {});
    await expect(co.acknowledgeDistribution(db, fx.actors.engineerA, mine.id, {})).rejects.toMatchObject({ code: "ALREADY_CONFIRMED" });
    await expect(co.acknowledgeDistribution(db, fx.actors.engineerA, company.id, { note: "x" })).rejects.toMatchObject({ status: 403 });
    await expect(co.acknowledgeDistribution(db, fx.actors.pmA, company.id, {})).rejects.toMatchObject({ code: "NOTE_REQUIRED" });
    await co.acknowledgeDistribution(db, fx.actors.pmA, company.id, { note: "Email from their engineer" });
    await expect(db.execute(sql`update drawing_distributions set acknowledged_at = null, acknowledged_by = null where id = ${mine.id}`)).rejects.toThrow();
    const set = await co.currentDrawings(db, fx.actors.engineerA, fx.projA.id);
    expect(set.find((x) => x.number === "M-401")).toMatchObject({ revision: "1", isNew: true, receipts: { sent: 3, confirmed: 2 }, myReceipt: { acknowledgedAt: expect.any(Date) } });
    const board = await co.coordinationBoard(db, fx.actors.pmA, fx.projA.id);
    expect(board.groups.flatMap((g) => g.items).filter((i) => i.kind === "drawing_receipt").map((i) => i.owner.id)).toEqual([fx.actors.foremanA.userId]);
  });
});

describe("site queries", () => {
  let qId: string;
  it("goes to one person with a due date in working days; only they (or the PM) answer", async () => {
    await expect(co.createQuery(db, fx.actors.engineerA, { projectId: fx.projA.id, discipline: "mechanical", subject: "x", question: "y", assigneeUserId: fx.actors.engineerB.userId }))
      .rejects.toMatchObject({ code: "OWNER_NOT_ON_PROJECT" });
    const photo = await co.uploadFile(db, fx.actors.engineerA, { projectId: fx.projA.id, name: "duct.jpg", data: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]) });
    const q = await co.createQuery(db, fx.actors.engineerA, { projectId: fx.projA.id, discipline: "mechanical", subject: "Duct clashes with beam at C/4", question: "Can we drop the duct 150 mm?",
      blockedActivity: "Ceiling closing L4", priority: "urgent", assigneeUserId: fx.actors.pmA.userId, fileIds: [photo.id] });
    qId = q.id;
    expect(q).toMatchObject({ number: expect.stringMatching(/^SQ-\d{4}-00001$/), status: "open", dueDate: addWorkdays(today, 1) });
    await expect(co.answerQuery(db, fx.actors.foremanA, q.id, { answer: "yes" })).rejects.toMatchObject({ status: 403 });
    await co.answerQuery(db, fx.actors.pmA, q.id, { answer: "Drop 100 mm only; keep 2600 clear." });
  });

  it("the person who raised it sends it back or closes it; every step is kept", async () => {
    await expect(co.returnQuery(db, fx.actors.engineerA, qId, { note: "" })).rejects.toMatchObject({ code: "NOTE_REQUIRED" });
    await co.returnQuery(db, fx.actors.engineerA, qId, { note: "100 mm still clashes with the sprinkler main." });
    await co.answerQuery(db, fx.actors.pmA, qId, { answer: "Reroute the sprinkler branch; drawing to follow." });
    await co.closeQuery(db, fx.actors.engineerA, qId, {});
    const q = await co.getQuery(db, fx.actors.pmA, qId);
    expect(q.events.map((e) => e.toStatus)).toEqual(["open", "answered", "open", "answered", "closed"]);
    expect(q.files).toHaveLength(1);
    await expect(db.execute(sql`delete from site_query_events`)).rejects.toThrow();
  });

  it("a query the consultant must answer becomes a draft RFI", async () => {
    const q = await co.createQuery(db, fx.actors.engineerA, { projectId: fx.projA.id, discipline: "architectural", subject: "Tile layout at lobby", question: "Pattern not shown.", assigneeUserId: fx.actors.pmA.userId });
    await expect(co.escalateQuery(db, fx.actors.engineerA, q.id)).rejects.toMatchObject({ status: 403 });
    const { rfiId } = await co.escalateQuery(db, fx.actors.pmA, q.id);
    const [r] = await db.select().from(rfis).where(eq(rfis.id, rfiId));
    expect(r).toMatchObject({ status: "draft", subject: "Tile layout at lobby" });
    expect((await co.getQuery(db, fx.actors.pmA, q.id))).toMatchObject({ status: "escalated", rfiNumber: r.number });
  });
});

describe("meetings and actions", () => {
  let meetingId: string;
  it("minutes carry actions with one owner each; issued minutes are locked", async () => {
    await expect(co.createMeeting(db, fx.actors.engineerA, { projectId: fx.projA.id, type: "coordination", title: "x", meetingDate: today })).rejects.toMatchObject({ status: 403 });
    const m = await co.createMeeting(db, fx.actors.pmA, { projectId: fx.projA.id, type: "coordination", title: "MEP coordination #12", meetingDate: today, attendees: "PM, site engineer, MEP sub",
      minutes: "1. Level 4 ceiling clash discussed.", actions: [
        { title: "Issue sprinkler reroute sketch", ownerUserId: fx.actors.engineerA.userId, dueDate: addDays(today, 2) },
        { title: "Submit revised duct shop drawing", ownerCompanyId: sub.id, dueDate: addDays(today, -6), priority: "urgent" },
      ] });
    meetingId = m.id;
    await expect(co.createMeeting(db, fx.actors.pmA, { projectId: fx.projA.id, type: "coordination", title: "x", meetingDate: today, actions: [{ title: "No owner", dueDate: today }] }))
      .rejects.toMatchObject({ code: "OWNER_REQUIRED" });
    await co.issueMeeting(db, fx.actors.pmA, m.id);
    await expect(co.updateMeeting(db, fx.actors.pmA, m.id, { type: "coordination", title: "edited", meetingDate: today, minutes: "changed", version: 2 })).rejects.toMatchObject({ code: "ISSUED" });
    await expect(db.execute(sql`update meetings set minutes = 'rewritten'`)).rejects.toThrow();
    const got = await co.getMeeting(db, fx.actors.engineerA, m.id);
    expect(got.actions.map((a) => [a.ownerName, a.status])).toEqual([["Test MEP Subcontractor", "open"], ["engineer.a", "open"]]);
  });

  it("the owner closes their action; someone else must say how it was done", async () => {
    const acts = await co.listActions(db, fx.actors.pmA, { meetingId });
    const mine = acts.find((a) => a.ownerUserId === fx.actors.engineerA.userId)!;
    const company = acts.find((a) => a.ownerCompanyId === sub.id)!;
    expect(company.daysLate).toBe(6);
    await expect(co.completeAction(db, fx.actors.foremanA, mine.id, {})).rejects.toMatchObject({ status: 403 });
    await co.completeAction(db, fx.actors.engineerA, mine.id, {});
    await expect(co.completeAction(db, fx.actors.pmA, company.id, {})).rejects.toMatchObject({ code: "NOTE_REQUIRED" });
  });

  it("the board groups open items by who holds them, late first, and the overview rates coordination", async () => {
    const board = await co.coordinationBoard(db, fx.actors.pmA, fx.projA.id);
    expect(board.groups[0]).toMatchObject({ owner: { kind: "company", name: "Test MEP Subcontractor" }, late: 1, worst: 6 });
    const o = await overview(db, fx.actors.pmA);
    const row = o.projects.find((p) => p.project.id === fx.projA.id)!;
    expect(row.coordination).toMatchObject({ late: 1, worstDaysLate: 6, rag: "red" });
    expect(row.attention).toEqual(expect.arrayContaining([expect.stringMatching(/1 coordination item late \(worst 6 days\)/)]));
    const mine = await co.myItems(db, fx.actors.foremanA);
    expect(mine.map((i) => i.kind)).toEqual(["drawing_receipt"]);
    await expect(co.coordinationBoard(db, fx.actors.engineerB, fx.projA.id)).rejects.toMatchObject({ status: 404 });
  });
});

describe("email alerts", () => {
  it("sends queued emails, retries failures, and queues one morning summary per person per day", async () => {
    const before = (await db.select().from(emailOutbox)).filter((m) => !m.sentAt).length;
    expect(before).toBeGreaterThan(0);
    const sent: string[] = [];
    let fail = true;
    const mailer = { send: async (m: { to: string }) => { if (fail) { fail = false; throw new Error("SMTP down"); } sent.push(m.to); } };
    const n = await sendPending(db, mailer);
    expect(n).toBe(before - 1);
    expect((await db.select().from(emailOutbox)).filter((m) => m.lastError === "SMTP down")).toHaveLength(1);
    expect(await sendPending(db, mailer)).toBe(1);
    const itemsFor = async (userId: string) => (await co.myItems(db, (await import("../server/auth/actor.js").then((m) => m.loadActor(db, userId)))!)).map((i) => ({ ...i, path: i.path }));
    const q1 = await queueDigests(db, itemsFor, today);
    expect(q1).toBeGreaterThan(0);
    expect(await queueDigests(db, itemsFor, today)).toBe(0);
    expect((await db.select().from(emailOutbox).where(eq(emailOutbox.kind, "digest"))).some((m) => m.toEmail === "foreman.a@test.local")).toBe(true);
  });
});

describe("two-step sign-in", () => {
  let app: FastifyInstance;
  let strict: FastifyInstance;
  beforeAll(async () => {
    app = await buildApp(db, { sessionTtlHours: 1, cookieSecure: false, loginRateLimit: 1000 });
    strict = await buildApp(db, { sessionTtlHours: 1, cookieSecure: false, loginRateLimit: 1000, require2fa: true });
  });
  const login = (a: FastifyInstance, email: string) => a.inject({ method: "POST", url: "/api/auth/login", headers: { [CSRF_HEADER]: "1" }, payload: { email, password: PASSWORD } });
  const call = (a: FastifyInstance, cookie: string, method: "GET" | "POST", url: string, payload?: unknown) =>
    a.inject({ method, url, payload: payload as never, headers: { cookie: `edge_session=${cookie}`, [CSRF_HEADER]: "1" } });
  const cookieOf = (r: { cookies: { name: string; value: string }[] }) => r.cookies.find((c) => c.name === "edge_session")!.value;

  it("matches the RFC 6238 test vector", () => {
    // RFC 6238 appendix B, SHA-1, T = 59 s → 94287082 (8 digits); 6 digits = 287082.
    expect(hotp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 1)).toBe("287082");
    expect(verifyTotp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", "287082", 59_000)).toBe(true);
  });

  it("set up with a code from the app; then sign-in needs the code, or a recovery code once", async () => {
    const c = cookieOf(await login(app, "store.a@test.local"));
    const setup = (await call(app, c, "POST", "/api/auth/2fa/setup")).json();
    expect(setup.qrSvg).toMatch(/^<svg/);
    expect((await call(app, c, "POST", "/api/auth/2fa/enable", { code: "000000" })).statusCode).toBe(422);
    const enabled = (await call(app, c, "POST", "/api/auth/2fa/enable", { code: totp(setup.secret) })).json();
    expect(enabled.recoveryCodes).toHaveLength(8);

    const step1 = (await login(app, "store.a@test.local"));
    expect(step1.cookies.find((x) => x.name === "edge_session")).toBeUndefined();
    const { challenge } = step1.json();
    const verify = (code: string, ch = challenge) => app.inject({ method: "POST", url: "/api/auth/login/verify", headers: { [CSRF_HEADER]: "1" }, payload: { challenge: ch, code } });
    expect((await verify("123456")).statusCode).toBe(401);
    const ok = await verify(totp(setup.secret));
    expect(ok.statusCode).toBe(200);
    expect(ok.json().twoFactorEnabled).toBe(true);
    expect((await verify(totp(setup.secret))).json().error.code).toBe("CHALLENGE_EXPIRED");

    const rc = enabled.recoveryCodes[0];
    expect((await verify(rc, (await login(app, "store.a@test.local")).json().challenge)).statusCode).toBe(200);
    expect((await verify(rc, (await login(app, "store.a@test.local")).json().challenge)).statusCode).toBe(401);
  });

  it("when required, people without it can only set it up", async () => {
    const c = cookieOf(await login(strict, "proc@test.local"));
    expect((await call(strict, c, "GET", "/api/dashboard")).json().error.code).toBe("TWO_FACTOR_SETUP_REQUIRED");
    expect((await call(strict, c, "GET", "/api/auth/me")).json()).toMatchObject({ twoFactorSetupRequired: true });
    expect((await call(strict, c, "POST", "/api/auth/2fa/setup")).statusCode).toBe(200);
  });
});

describe("data checks", () => {
  it("a query and an action always have exactly one owner (database rule)", async () => {
    const [q] = await db.select().from(siteQueries).limit(1);
    await expect(db.update(siteQueries).set({ assigneeCompanyId: sub.id }).where(eq(siteQueries.id, q.id))).rejects.toThrow();
    const [a] = await db.select().from(actions).where(sql`${actions.ownerUserId} is not null`).limit(1);
    await expect(db.update(actions).set({ ownerUserId: null }).where(eq(actions.id, a.id))).rejects.toThrow();
  });
});

describe("search (version 3 interface)", () => {
  it("finds documents by number or words, only in the person's projects and permissions", async () => {
    const { search } = await import("../server/services/search.js");
    const pm = await search(db, fx.actors.pmA, "duct");
    expect(pm.map((h) => h.kind)).toEqual(expect.arrayContaining(["site_query"]));
    expect(pm.every((h) => h.projectCode === "T-A")).toBe(true);
    expect((await search(db, fx.actors.pmA, "SQ-")).length).toBeGreaterThan(0);
    expect(await search(db, fx.actors.engineerB, "duct")).toEqual([]);
    expect(await search(db, fx.actors.pmA, "d")).toEqual([]);
    expect((await search(db, fx.actors.foremanA, "Tile layout")).some((h) => h.kind === "rfi")).toBe(true);
    expect((await search(db, fx.actors.storeA, "Tile layout")).some((h) => h.kind === "rfi")).toBe(false);
  });
});

describe("project pulse (version 3.1)", () => {
  it("measures answer times against the due dates and lists recent events, only inside the project", async () => {
    const { projectPulse } = await import("../server/services/pulse.js");
    // A second query, answered after its due date.
    const late = await co.createQuery(db, fx.actors.engineerA, { projectId: fx.projA.id, discipline: "structural", subject: "Sleeve through slab edge", question: "Allowed?", assigneeUserId: fx.actors.pmA.userId });
    await co.answerQuery(db, fx.actors.pmA, late.id, { answer: "Yes, 300 mm from the edge." });
    await db.update(siteQueries).set({ dueDate: addDays(today, -1), createdAt: new Date(Date.now() - 6 * 86_400_000) }).where(eq(siteQueries.id, late.id));

    const p = await projectPulse(db, fx.actors.foremanA, fx.projA.id);
    expect(p.queries).toMatchObject({ answered: 2, onTimePct: 50 });
    expect(p.queries.avgWorkdays).toBeGreaterThan(0);
    expect(p.drawings.sent).toBeGreaterThanOrEqual(3);
    expect(p.drawings.confirmed + p.drawings.waiting).toBe(p.drawings.sent);
    expect(p.actions.closed).toBeGreaterThanOrEqual(1);
    expect(p.activity.length).toBeGreaterThan(0);
    expect(p.activity.some((e) => e.verb === "answered" && e.number === late.number)).toBe(true);
    expect(p.activity.some((e) => e.kind === "drawing" && e.verb.startsWith("sent to"))).toBe(true);
    expect([...p.activity].sort((a, b) => b.at.localeCompare(a.at))).toEqual(p.activity);
    expect(JSON.stringify(p)).not.toMatch(/price|cost|rate/i);
    await expect(projectPulse(db, fx.actors.engineerB, fx.projA.id)).rejects.toMatchObject({ status: 404 });
  });
});
