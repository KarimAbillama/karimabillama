/**
 * Email alerts through EDGE's own mail server (SMTP settings in edge.env). Messages are first written
 * to email_outbox inside the same transaction as the change they report, then sent by a background
 * loop, so a mail-server outage never blocks work and nothing is lost (A-55).
 *  - "instant": an email when something is assigned to you, plus the morning summary;
 *  - "daily": the morning summary only; "off": nothing.
 * WhatsApp: the screens offer "Share on WhatsApp" links; automatic WhatsApp messages need a WhatsApp
 * Business API account and are not sent by the system (A-56).
 */
import { and, asc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import type { DB, DbOrTx } from "../db/client.js";
import { emailOutbox, users } from "../db/schema.js";
import { businessToday } from "../lib/dates.js";

export const publicUrl = () => (process.env.PUBLIC_URL || "").replace(/\/+$/, "");
export const link = (path: string) => `${publicUrl()}${path}`;

/** Queues an assignment email for one person, if they want instant emails. */
export async function notifyUser(db: DbOrTx, userId: string | null | undefined, subject: string, lines: string[], path: string, kind: string) {
  if (!userId) return;
  const [u] = await db.select({ email: users.email, fullName: users.fullName, isActive: users.isActive, emailAlerts: users.emailAlerts }).from(users).where(eq(users.id, userId));
  if (!u || !u.isActive || u.emailAlerts !== "instant") return;
  const body = [`Hello ${u.fullName},`, "", ...lines, "", `Open it: ${link(path)}`, "", "— EDGE SCM (reply to the sender, not to this email)"].join("\n");
  await db.insert(emailOutbox).values({ toEmail: u.email, subject: `[EDGE SCM] ${subject}`, body, kind });
}

export interface DigestItem { number: string; title: string; dueDate: string | null; daysLate: number; projectCode: string; path: string }

/** One morning summary per person per day with everything waiting on them (skipped when empty). */
export async function queueDigests(db: DB, itemsFor: (userId: string) => Promise<DigestItem[]>, today = businessToday()) {
  const people = await db.select().from(users).where(and(eq(users.isActive, true), inArray(users.emailAlerts, ["instant", "daily"])));
  let queued = 0;
  for (const u of people) {
    const subject = `[EDGE SCM] Your open items on ${today}`;
    const [already] = await db.select({ id: emailOutbox.id }).from(emailOutbox).where(and(eq(emailOutbox.toEmail, u.email), eq(emailOutbox.kind, "digest"), eq(emailOutbox.subject, subject)));
    if (already) continue;
    const items = await itemsFor(u.id);
    if (!items.length) continue;
    const late = items.filter((i) => i.daysLate > 0);
    const line = (i: DigestItem) => `- ${i.projectCode} ${i.number}: ${i.title}${i.dueDate ? ` (due ${i.dueDate}${i.daysLate > 0 ? `, ${i.daysLate} days late` : ""})` : ""}\n  ${link(i.path)}`;
    const body = [
      `Hello ${u.fullName},`, "",
      `${items.length} item(s) are waiting on you${late.length ? `, ${late.length} late` : ""}.`, "",
      ...(late.length ? ["LATE", ...late.map(line), ""] : []),
      ...(items.length > late.length ? ["OPEN", ...items.filter((i) => i.daysLate <= 0).map(line), ""] : []),
      `All your items: ${link("/today")}`,
    ].join("\n");
    await db.insert(emailOutbox).values({ toEmail: u.email, subject, body, kind: "digest" });
    queued++;
  }
  return queued;
}

export interface Mailer { send(m: { to: string; subject: string; text: string }): Promise<void> }

/** Mailer from SMTP_* settings, or null when email is not set up. */
export async function smtpMailer(): Promise<Mailer | null> {
  const host = process.env.SMTP_HOST;
  if (!host) return null;
  const nodemailer = await import("nodemailer");
  const transport = nodemailer.createTransport({
    host, port: Number(process.env.SMTP_PORT || 587), secure: process.env.SMTP_SECURE === "true",
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" } : undefined,
  });
  const from = process.env.SMTP_FROM || process.env.SMTP_USER || "edge-scm@localhost";
  return { send: async (m) => { await transport.sendMail({ from, to: m.to, subject: m.subject, text: m.text }); } };
}

/** Sends waiting emails (oldest first). Failed ones are retried up to 5 times. */
export async function sendPending(db: DB, mailer: Mailer, limit = 50) {
  const rows = await db.select().from(emailOutbox).where(and(isNull(emailOutbox.sentAt), lt(emailOutbox.attempts, 5))).orderBy(asc(emailOutbox.createdAt)).limit(limit);
  let sent = 0;
  for (const r of rows) {
    try {
      await mailer.send({ to: r.toEmail, subject: r.subject, text: r.body });
      await db.update(emailOutbox).set({ sentAt: new Date(), attempts: r.attempts + 1, lastError: null }).where(eq(emailOutbox.id, r.id));
      sent++;
    } catch (e) {
      await db.update(emailOutbox).set({ attempts: sql`${emailOutbox.attempts} + 1`, lastError: String((e as Error).message).slice(0, 500) }).where(eq(emailOutbox.id, r.id));
    }
  }
  return sent;
}
