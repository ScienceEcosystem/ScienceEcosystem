// Monthly bandwidth safeguard (2026-12-20).
//
// Render includes 5 GB of outbound traffic a month and bills $0.15 per GB
// above that, without offering a spending cap. This is our own cap: the app
// keeps a running total for the month (in the database, so restarts don't
// reset it) and slows itself down before the limit:
//
//   ahead of the month's pace       → AI-training crawlers and other bots wait
//   10% further ahead, or 85% used  → search engines and AI search wait too
//   100% of the limit               → everyone gets a tiny "back soon" page
//
// The count is an estimate, set to run slightly high. Render compresses text
// after it leaves the app. Measured: 18 h on 18-19 Dec 2026, app 730 MB vs
// Render 403 MB; 22 h on 20-21 Dec (mostly big OpenAlex JSON lists, which
// compress well), app 943 MB vs Render 246 MB, where text at 30% gives about
// 330 MB. Images and other binaries count in full, text at 30%, plus a fixed
// amount per request for headers and our own outgoing calls.
// Copies that Cloudflare serves never reach the app and cost nothing.

import { visitorKind } from "./visitor-kind.js";

const GB = 1024 ** 3;
const PER_REQUEST = 1500;
const TEXT_SHARE = 0.3;
const TEXT_TYPE = /^(text\/|application\/(json|javascript|xml|manifest|ld\+json)|image\/svg)/i;

// 4.5 rather than 5 leaves room for what the app can't see itself.
export function limitBytes(env = process.env) {
  const gb = Number(env.BANDWIDTH_LIMIT_GB);
  return (Number.isFinite(gb) && gb > 0 ? gb : 4.5) * GB;
}

export function estimateBytes(bytes, contentType) {
  return Math.round(bytes * (TEXT_TYPE.test(String(contentType || "")) ? TEXT_SHARE : 1)) + PER_REQUEST;
}

const monthOf = (d) => d.toISOString().slice(0, 7);
const monthStart = (d, add = 0) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + add, 1);

// What to do with this visitor right now: "ok", "wait" (a bot, come back
// later) or "stop" (limit reached, everyone).
export function decide(kind, used, limit, now = new Date()) {
  if (used >= limit) return "stop";
  if (kind === "people") return "ok";
  const part = (now - monthStart(now)) / (monthStart(now, 1) - monthStart(now));
  const pace = limit * (0.1 + 0.9 * part); // 10% head start on day 1
  if (kind === "ai-training" || kind === "other-bot") return used > pace ? "wait" : "ok";
  return used > pace + 0.1 * limit || used > 0.85 * limit ? "wait" : "ok";
}

// getPool is a function because the app sets this up before its database pool.
export function createBandwidthGuard(getPool, { limit = limitBytes() } = {}) {
  let month = monthOf(new Date());
  let saved = 0;   // what the database has for this month
  let pending = 0; // counted here, not yet saved
  let ready = false, flushing = null;

  const roll = () => {
    const m = monthOf(new Date());
    if (m !== month) { month = m; saved = 0; pending = 0; }
  };
  const used = () => { roll(); return saved + pending; };

  async function save() {
    const pool = getPool();
    if (!pool) return;
    roll();
    const m = month, add = pending;
    if (!ready) {
      await pool.query(`CREATE TABLE IF NOT EXISTS bandwidth_months (month TEXT PRIMARY KEY, bytes BIGINT NOT NULL DEFAULT 0)`);
      ready = true;
    }
    const { rows } = await pool.query(
      `INSERT INTO bandwidth_months (month, bytes) VALUES ($1, $2)
       ON CONFLICT (month) DO UPDATE SET bytes = bandwidth_months.bytes + EXCLUDED.bytes
       RETURNING bytes`, [m, add]);
    if (m === month) { saved = Number(rows[0].bytes); pending -= add; }
  }
  // One save at a time; a failed one keeps its bytes pending for the next.
  const flush = () => flushing || (flushing = save()
    .catch(e => console.error("[bandwidth] could not save the month total:", e.message))
    .finally(() => { flushing = null; }));
  setImmediate(flush);
  setInterval(flush, 60 * 1000).unref();

  return {
    flush,
    count(bytes, contentType) { roll(); pending += estimateBytes(bytes, contentType); },
    summary: () => `month ${(used() / GB).toFixed(2)} of ${(limit / GB).toFixed(1)} GB`,
    middleware(req, res, next) {
      // Crawlers read a missing robots.txt as "stay away from everything".
      if (req.path === "/robots.txt") return next();
      const ua = req.get("user-agent") || "";
      // The keep-awake monitor counts as a person, so it only fails (and
      // emails us) once the site is really stopped.
      const kind = /UptimeRobot/i.test(ua) ? "people" : visitorKind(ua).kind;
      const now = new Date();
      const verdict = decide(kind, used(), limit, now);
      if (verdict === "ok") return next();
      res.removeHeader("Content-Security-Policy");
      res.set("Cache-Control", "no-store");
      if (verdict === "wait") {
        return res.set("Retry-After", "21600").status(429).type("text/plain").send("Busy, please come back later.");
      }
      const back = new Date(monthStart(now, 1));
      res.set("Retry-After", String(Math.ceil((back - now) / 1000))).status(503);
      if (req.path.startsWith("/api/")) return res.json({ error: "ScienceEcosystem has reached its traffic limit for this month." });
      const day = back.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
      return res.type("html").send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Back on ${day} | ScienceEcosystem</title><body style="font:18px/1.6 system-ui;max-width:34em;margin:15vh auto;padding:0 1em"><h1>Back on ${day}</h1><p>ScienceEcosystem is free and runs on a small budget, and this month's traffic has used it up. Your library and account are safe.</p>`);
    }
  };
}
