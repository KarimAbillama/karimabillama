import { buildApp } from "./app.js";
import { purgeExpiredSessions } from "./auth/sessions.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db/client.js";
import { businessToday } from "./lib/dates.js";
import { queueDigests, sendPending, smtpMailer } from "./services/notify.js";
import { digestItemsFor } from "./services/coordination.js";

const config = loadConfig();
if (config.production && !config.cookieSecure) {
  console.warn("WARNING: running in production without HTTPS. Set TLS_PFX_FILE (or TLS_CERT_FILE/TLS_KEY_FILE), or COOKIE_SECURE=true behind an HTTPS proxy.");
}
const db = createDb(config.databaseUrl);
const app = await buildApp(db, {
  sessionTtlHours: config.sessionTtlHours, cookieSecure: config.cookieSecure, logger: true, serveWeb: config.production,
  webDir: config.webDir, https: config.https ?? undefined, require2fa: config.require2fa,
});
setInterval(() => void purgeExpiredSessions(db).catch(() => undefined), 3_600_000).unref();

// Email: send queued alerts every minute; queue the morning summaries once a day (Dubai time).
const mailer = await smtpMailer();
if (mailer) {
  let lastDigest = "";
  setInterval(() => {
    void (async () => {
      const now = new Date();
      const today = businessToday(now);
      const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dubai", hour: "2-digit", hour12: false }).format(now));
      if (hour >= config.digestHour && lastDigest !== today) { lastDigest = today; await queueDigests(db, (id) => digestItemsFor(db, id), today); }
      await sendPending(db, mailer);
    })().catch((e) => app.log.error(e));
  }, 60_000).unref();
} else {
  app.log.info("Email alerts are off: set SMTP_HOST (and SMTP_USER, SMTP_PASS, SMTP_FROM) in the settings to turn them on.");
}
await app.listen({ port: config.port, host: config.host });
