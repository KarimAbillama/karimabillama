import { createHash, randomBytes } from "node:crypto";
import { hash as argonHash, verify as argonVerify } from "@node-rs/argon2";
import { and, eq, gt, lt, ne } from "drizzle-orm";
import type { DB } from "../db/client.js";
import { loginChallenges, sessions, users } from "../db/schema.js";
import { hashRecovery, newRecoveryCodes, newSecret, otpauthUrl, verifyTotp } from "../lib/totp.js";

// Password hashing uses Argon2id via a maintained library; no custom cryptography.
export const hashPassword = (pw: string) => argonHash(pw);
export const verifyPassword = (hash: string, pw: string) => argonVerify(hash, pw).catch(() => false);

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= argonHash("timing-equaliser-not-a-password"));

export type LoginResult =
  | { ok: true; token: string; userId: string; challenge?: undefined }
  | { ok: true; challenge: string; userId: string; token?: undefined }
  | { ok: false; reason: "invalid" | "locked" };

const CHALLENGE_MINUTES = 5;
const MAX_CODE_ATTEMPTS = 5;

async function createSession(db: DB, userId: string, ttlHours: number, meta: { ip?: string; ua?: string }) {
  const token = randomBytes(32).toString("base64url");
  await db.insert(sessions).values({
    tokenHash: sha256(token), userId, expiresAt: new Date(Date.now() + ttlHours * 3_600_000), ip: meta.ip, userAgent: meta.ua?.slice(0, 300),
  });
  await db.update(users).set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(users.id, userId));
  return token;
}

export async function login(db: DB, email: string, password: string, ttlHours: number, meta: { ip?: string; ua?: string }): Promise<LoginResult> {
  const [u] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase()));
  if (!u || !u.isActive) {
    await verifyPassword(await getDummyHash(), password); // keep response time similar for unknown emails
    return { ok: false, reason: "invalid" };
  }
  if (u.lockedUntil && u.lockedUntil > new Date()) return { ok: false, reason: "locked" };
  if (!(await verifyPassword(u.passwordHash, password))) {
    const failed = u.failedLoginCount + 1;
    await db.update(users).set({
      failedLoginCount: failed >= MAX_FAILED ? 0 : failed,
      lockedUntil: failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
    }).where(eq(users.id, u.id));
    return { ok: false, reason: "invalid" };
  }
  if (u.totpEnabledAt && u.totpSecret) {
    // Password accepted; the second step (code from the authenticator app) is still needed.
    const challenge = randomBytes(32).toString("base64url");
    await db.insert(loginChallenges).values({ tokenHash: sha256(challenge), userId: u.id, expiresAt: new Date(Date.now() + CHALLENGE_MINUTES * 60_000) });
    await db.update(users).set({ failedLoginCount: 0, lockedUntil: null }).where(eq(users.id, u.id));
    return { ok: true, challenge, userId: u.id };
  }
  return { ok: true, token: await createSession(db, u.id, ttlHours, meta), userId: u.id };
}

/** Second step of sign-in: a code from the authenticator app, or one of the person's recovery codes. */
export async function verifyLoginCode(db: DB, challenge: string, code: string, ttlHours: number, meta: { ip?: string; ua?: string }):
  Promise<{ ok: true; token: string; userId: string; usedRecoveryCode: boolean } | { ok: false; reason: "expired" | "invalid" }> {
  const [c] = await db.select().from(loginChallenges).where(eq(loginChallenges.tokenHash, sha256(challenge)));
  if (!c || c.expiresAt < new Date() || c.attempts >= MAX_CODE_ATTEMPTS) {
    if (c) await db.delete(loginChallenges).where(eq(loginChallenges.tokenHash, c.tokenHash));
    return { ok: false, reason: "expired" };
  }
  const [u] = await db.select().from(users).where(eq(users.id, c.userId));
  if (!u || !u.isActive || !u.totpSecret || !u.totpEnabledAt) return { ok: false, reason: "expired" };
  let usedRecoveryCode = false;
  let ok = verifyTotp(u.totpSecret, code);
  if (!ok) {
    const h = hashRecovery(code);
    const left = u.totpRecoveryHashes ?? [];
    if (left.includes(h)) {
      ok = true; usedRecoveryCode = true;
      await db.update(users).set({ totpRecoveryHashes: left.filter((x) => x !== h) }).where(eq(users.id, u.id));
    }
  }
  if (!ok) {
    await db.update(loginChallenges).set({ attempts: c.attempts + 1 }).where(eq(loginChallenges.tokenHash, c.tokenHash));
    return { ok: false, reason: "invalid" };
  }
  await db.delete(loginChallenges).where(eq(loginChallenges.tokenHash, c.tokenHash));
  return { ok: true, token: await createSession(db, u.id, ttlHours, meta), userId: u.id, usedRecoveryCode };
}

/** Starts setting up two-step sign-in: a new secret, not active until a code from it is confirmed. */
export async function beginTotpSetup(db: DB, userId: string) {
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (u.totpEnabledAt) return { ok: false as const, message: "Two-step sign-in is already on." };
  const secret = newSecret();
  await db.update(users).set({ totpSecret: secret }).where(eq(users.id, userId));
  return { ok: true as const, secret, otpauthUrl: otpauthUrl(secret, u.email) };
}

export async function enableTotp(db: DB, userId: string, code: string) {
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (u.totpEnabledAt) return { ok: false as const, message: "Two-step sign-in is already on." };
  if (!u.totpSecret || !verifyTotp(u.totpSecret, code)) return { ok: false as const, message: "That code is not right. Check the time on your phone and try the newest code." };
  const { codes, hashes } = newRecoveryCodes();
  await db.update(users).set({ totpEnabledAt: new Date(), totpRecoveryHashes: hashes }).where(eq(users.id, userId));
  return { ok: true as const, recoveryCodes: codes };
}

/** Turns two-step sign-in off (the person with their password, or an admin reset from the server). */
export async function disableTotp(db: DB, userId: string) {
  await db.update(users).set({ totpSecret: null, totpEnabledAt: null, totpRecoveryHashes: null }).where(eq(users.id, userId));
}

export async function resolveSession(db: DB, token: string): Promise<string | null> {
  const [s] = await db
    .select({ userId: sessions.userId })
    .from(sessions)
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, new Date())));
  return s?.userId ?? null;
}

export async function logout(db: DB, token: string) {
  await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
}

export async function purgeExpiredSessions(db: DB) {
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
}

/** Password rule (A-40): at least 10 characters, not the email address, and different from the current one. */
export function passwordProblem(pw: string, email: string): string | null {
  if (pw.length < 10) return "Use at least 10 characters.";
  if (pw.length > 200) return "That password is too long.";
  if (pw.trim().toLowerCase() === email.trim().toLowerCase()) return "Do not use your email address as the password.";
  return null;
}

/** Changes the signed-in user's password and signs out their other sessions. */
export async function changePassword(db: DB, userId: string, currentToken: string, current: string, next: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (!u || !(await verifyPassword(u.passwordHash, current))) return { ok: false, message: "Your current password is not correct." };
  const problem = passwordProblem(next, u.email);
  if (problem) return { ok: false, message: problem };
  if (await verifyPassword(u.passwordHash, next)) return { ok: false, message: "Choose a password different from the current one." };
  await db.update(users).set({ passwordHash: await hashPassword(next), mustChangePassword: false }).where(eq(users.id, userId));
  await db.delete(sessions).where(and(eq(sessions.userId, userId), ne(sessions.tokenHash, sha256(currentToken))));
  return { ok: true };
}
