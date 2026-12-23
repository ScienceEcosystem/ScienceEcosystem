// server/index.js
import vm from "vm";
import express from "express";
import fetch from "node-fetch";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import crypto from "crypto";
import dns from "dns";
import net from "net";
import http from "http";
import https from "https";
import pkg from "pg";
import { resolveArtifacts } from "./artifacts-resolver.js";
import { resolveLivingPaper } from "./living-paper-cache.js";
import { checkJournalIntegrity, clearJournalIntegrityCache } from "./journal-integrity.js";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { PDFParse } from "pdf-parse";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import * as z from "zod/v4";
const { Pool } = pkg;
const fsp = fs.promises;
import paperRoutes from "../routes/paper.js";
import citeRoutes, { citeDoi, CiteError, crossrefCsl } from "./cite.js";
import refcheckRoutes from "./refcheck.js";
import integrationRoutes from "./integrations.js";
import { BoundedCache, memoryReport } from "./memcache.js";
import { visitorKind } from "./visitor-kind.js";
import { createBandwidthGuard } from "./bandwidth-guard.js";
import { isPrivateAddress, safeHttpAgent, safeHttpsAgent } from "./safe-fetch.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });

// ── AI features kill switch — defaults OFF. The citation-stance and topic-
// synthesis endpoints are public and keyed by high-cardinality IDs (paper
// IDs especially), so a bot can trivially generate unbounded distinct
// Claude API calls past the per-IP rate limiter. Set AI_FEATURES_ENABLED=true
// on Render to turn these back on once there's tighter abuse protection.
function aiFeaturesEnabled() {
  return process.env.AI_FEATURES_ENABLED === "true";
}

// ── Cloudflare R2 client (S3-compatible) ──────────────────────────────────────
const r2Client = process.env.R2_ACCOUNT_ID ? new S3Client({
  region: "auto",
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID || "",
    secretAccessKey: process.env.R2_SECRET_KEY || "",
  },
}) : null;
const R2_BUCKET = process.env.R2_BUCKET || "";

async function uploadToR2(key, buffer, contentType) {
  if (!r2Client) throw new Error("R2 not configured");
  await r2Client.send(new PutObjectCommand({
    Bucket: R2_BUCKET, Key: key, Body: buffer,
    ContentType: contentType || "application/pdf",
  }));
}

// Zotero's /file endpoint (and some publisher links) can return an HTML
// login/error page with a 200 status instead of the actual PDF — catch that
// before it ever gets stored, so the library badge never points at junk.
function isValidPdfBuffer(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 5 && buf.toString("ascii", 0, 5) === "%PDF-";
}

async function clearBrokenPdf(orcid, paperId) {
  await pool.query(`DELETE FROM library_pdfs WHERE orcid=$1 AND paper_id=$2`, [orcid, paperId]).catch(() => {});
  await pool.query(`UPDATE library_items SET local_pdf_path=NULL WHERE orcid=$1 AND id=$2`, [orcid, paperId]).catch(() => {});
}

async function streamFromR2(res, orcid, paperId, key) {
  try {
    // Some PDFs were stored before the %PDF- validation existed (e.g. Zotero
    // returning an HTML login page). Catch those here too so the badge clears
    // even for files that already made it into R2.
    const head = await r2Client.send(new HeadObjectCommand({ Bucket: R2_BUCKET, Key: key }));
    if (String(head.ContentType || "").toLowerCase().includes("html")) {
      await clearBrokenPdf(orcid, paperId);
      return res.status(404).json({ error: "PDF is corrupted (not a real PDF file). Please re-save using the browser extension." });
    }

    // Return the pre-signed URL as JSON — pdf-reader.js fetches it directly from R2.
    // Redirect approach fails because pdf.js withCredentials blocks cross-origin redirects.
    const signedUrl = await getSignedUrl(
      r2Client,
      new GetObjectCommand({ Bucket: R2_BUCKET, Key: key, ResponseContentType: "application/pdf" }),
      { expiresIn: 3600 }
    );
    res.json({ signedUrl });
  } catch (e) {
    if (e.name === "NoSuchKey" || e.$metadata?.httpStatusCode === 404) {
      await clearBrokenPdf(orcid, paperId);
      res.status(404).json({ error: "PDF no longer available. Please re-save using the browser extension." });
    } else {
      console.error("R2 GetObject error:", e);
      res.status(500).json({ error: "Failed to load PDF from storage." });
    }
  }
}

async function deleteFromR2(key) {
  if (!r2Client) return;
  await r2Client.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key })).catch(() => {});
}

const {
  PORT = 5173,
  SESSION_SECRET = "dev-secret",
  ORCID_BASE = "https://orcid.org",
  ORCID_API_BASE = "https://api.orcid.org/v3.0",
  ORCID_CLIENT_ID,
  ORCID_CLIENT_SECRET,
  ORCID_REDIRECT_URI,
  ORCID_SCOPE = "/authenticate",
  STATIC_DIR = "../",
  NODE_ENV = "development",
  COOKIE_DOMAIN,                // optional: ".scienceecosystem.org"
  DATABASE_URL,                 // Neon: postgresql://... ?sslmode=require
  ZOTERO_SYNC_INTERVAL_MS = 3600000,
  ADMIN_ORCID = ""              // set in .env — the ORCID that can access /admin.html
} = process.env;

if (!ORCID_CLIENT_ID || !ORCID_CLIENT_SECRET || !ORCID_REDIRECT_URI) {
  console.error("Missing ORCID env vars in .env");
  process.exit(1);
}
const HAS_DATABASE_URL = !!process.env.DATABASE_URL;
if (!HAS_DATABASE_URL) {
  console.warn("[db] DATABASE_URL not set; database-backed routes will be unavailable.");
}

const SESSION_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000; // 90 days

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
// The domain now sits behind our own Cloudflare zone, in front of Render's.
// req.ip would then be a Cloudflare edge address shared by many visitors, so
// prefer CF-Connecting-IP (Cloudflare sets and overwrites it on every proxied
// request, so a visitor can't forge it). Falls back to req.ip locally.
function clientIp(req) {
  const cf = req.get("cf-connecting-ip");
  return (cf && cf.length < 64 ? cf.trim() : "") || req.ip || "unknown";
}
// A whole library view can be cited at once — well past express.json's
// 100kb default. Parsed here first; the global parser below then skips it.
app.use("/api/cite", express.json({ limit: "5mb" }));
app.use(express.json());
if (NODE_ENV === "production" && String(SESSION_SECRET).length < 32) {
  console.warn("[security] SESSION_SECRET is shorter than 32 characters: set a long random value on Render.");
}
app.use(cookieParser(SESSION_SECRET));

// ── Security headers ──────────────────────────────────────────────────────────
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  // Browsers that have been here once only ever use https (180 days).
  if (NODE_ENV === "production") res.setHeader("Strict-Transport-Security", "max-age=15552000");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  // CSP: lock down to known origins. No 'unsafe-inline' for scripts (since
  // 2026-12-23): pages carry no inline <script> or on*="" handlers, so text
  // that slips into a page unescaped can't run. Keep it that way — put code
  // in scripts/*.js and use addEventListener / data-* attributes.
  // No *.github.io or whole-CDN script sources: anyone can publish there.
  res.setHeader("Content-Security-Policy", [
    "default-src 'self'",
    // 'wasm-unsafe-eval' lets the OCR engine (Tesseract.js, /ocr/) compile
    // its WebAssembly — it only permits wasm compilation, not JS eval().
    // api.altmetric.com: the Altmetric badge fetches its scores as JSONP (a
    // <script> tag), so it needs script-src, not only connect-src — without
    // it every badge stayed a grey "?".
    // cdn.jsdelivr.net only for the pinned 3Dmol build (topic pages' 3D model).
    "script-src 'self' 'wasm-unsafe-eval' https://d1bxh8uas1mnw7.cloudfront.net https://embed.altmetric.com https://api.altmetric.com https://cdn.jsdelivr.net/npm/3dmol@2.4.2/",
    "style-src 'self' 'unsafe-inline' https://*.github.io https://fonts.googleapis.com https://embed.altmetric.com",
    "font-src 'self' https://fonts.gstatic.com https://*.github.io data:",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https://api.openalex.org https://api.semanticscholar.org https://api.crossref.org https://pub.orcid.org https://api.orcid.org https://core.ac.uk https://unpaywall.org https://api.unpaywall.org https://zenodo.org https://api.altmetric.com https://d1bxh8uas1mnw7.cloudfront.net https://www.ebi.ac.uk https://*.wikipedia.org https://api.inaturalist.org https://www.inaturalist.org https://api.gbif.org https://*.r2.cloudflarestorage.com https://raw.githubusercontent.com https://*.github.io https://api.github.com",
    "media-src https://upload.wikimedia.org https://xeno-canto.org",
    // Living papers load from their own https://<owner>.github.io address in
    // a sandboxed frame (scripts/living-paper.js), never copied into our page.
    // 'self' alone blocked navigating to a living-paper's own Notebooks/
    // Other-Formats links (Analysis Notebook, Supplementary Information,
    // etc.) — the manuscript iframe starts as srcdoc (exempt from this
    // check), but clicking one of its own relative links resolves (via the
    // <base> tag living-paper.js injects) to a real https://*.github.io
    // URL, and navigating the iframe there is a frame-src-governed
    // navigation, not a srcdoc one — reported live as "can't open the
    // analysis workbook".
    "frame-src 'self' https://*.github.io",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'"
  ].join("; "));
  next();
});

// ── CSRF protection (double-submit cookie) ───────────────────────────────────
// Every visit gets a "csrf_token" cookie — unlike "sid", it's NOT httpOnly, so
// page JS can read it (scripts/session.js does, on every fetch). State-changing
// requests must echo it back in an X-CSRF-Token header. A cross-site attacker's
// page can make the browser *send* our cookies, but can't *read* csrf_token
// (different origin), so it can never produce a matching header.
const CSRF_COOKIE = "csrf_token";
// Cloudflare won't keep a copy of a response that sets a cookie, so files and
// public data that are the same for everyone go out without one. The page
// itself and calls like /api/me still set it. Keep the API paths in step with
// the Cloudflare cache rule.
const SHARED_FILE = /\.(?:js|mjs|css|map|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|wasm)$/i;
const SHARED_API = /^\/api\/(?:openalex\/|paper\/(?:artifacts|living-evidence)$|journal\/integrity$|integrations\/(?:alphafold\/model|string\/image)$)/;
const isShared = (req) => (req.method === "GET" || req.method === "HEAD")
  && (SHARED_API.test(req.path) || (SHARED_FILE.test(req.path) && !req.path.startsWith("/api/")));
// Everything under /api/ and /auth/ is private unless a route says otherwise
// (the public ones set their own "public" Cache-Control further on). This is
// the backstop: on 2026-12-23 a Cloudflare rule made every response
// cacheable, and logged-in /api/me and /api/library/full answers were served
// to other visitors. With "private, no-store" no shared cache may keep them.
app.use((req, res, next) => {
  if (/^\/(api|auth|mcp)(\/|$)/.test(req.path) && !isShared(req)) {
    res.set("Cache-Control", "private, no-store");
  }
  next();
});
app.use((req, res, next) => {
  if (!req.cookies?.[CSRF_COOKIE] && !isShared(req)) {
    res.cookie(CSRF_COOKIE, crypto.randomBytes(24).toString("hex"), {
      httpOnly: false,
      sameSite: "lax",
      secure: NODE_ENV === "production",
      path: "/",
      maxAge: SESSION_MAX_AGE_MS
    });
  }
  next();
});

// The browser extension authenticates with the same "sid" cookie but its
// background service worker can't read document.cookie to produce a matching
// header. Its Origin header (chrome-extension://… / moz-extension://…) is set
// by the browser itself and cannot be forged by a malicious webpage, so an
// origin allowlist is a legitimate substitute proof for that one client.
// Set EXTENSION_ORIGINS (comma-separated) in the environment once published.
const EXTENSION_ORIGINS = new Set(
  (process.env.EXTENSION_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean)
);
const CSRF_SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
app.use((req, res, next) => {
  if (CSRF_SAFE_METHODS.has(req.method)) return next();
  if (!req.path.startsWith("/api/") && !req.path.startsWith("/auth/")) return next();
  if (req.headers.origin && EXTENSION_ORIGINS.has(req.headers.origin)) return next();
  const header = req.headers["x-csrf-token"];
  const cookie = req.cookies?.[CSRF_COOKIE];
  if (!header || !cookie || header !== cookie) {
    return res.status(403).json({ error: "Security check failed — please refresh the page and try again." });
  }
  next();
});

// ── Bandwidth tally (2026-12-18) ─────────────────────────────────────────────
// Render's free plan shows only a daily bandwidth total (1.8–3 GB/day since
// 12-16, 5 GB free per month) and keeps no request log. Count the bytes the
// app writes per route group × visitor kind and log the top groups every
// 10 min ("[bandwidth]"), then reset. Bytes are before Render's compression,
// so read them as proportions. Nothing about a visitor is kept.
const BW_TALLY = new Map();
const bandwidthGuard = createBandwidthGuard(() => pool); // monthly limit, server/bandwidth-guard.js
function bwGroup(path) {
  if (path.startsWith("/api/")) return path.split("/").slice(0, 4).join("/").replace(/\/[^/]*\d[^/]*$/, "/:id");
  const ext = (path.match(/\.([a-z0-9]+)$/i) || [])[1];
  if (!ext || ext === "html") return "page " + (path.replace(/\.html$/, "") || "/");
  return "*." + ext.toLowerCase();
}
app.use((req, res, next) => {
  let bytes = 0;
  const count = (c, enc) => { if (c && typeof c !== "function") bytes += Buffer.isBuffer(c) ? c.length : Buffer.byteLength(String(c), typeof enc === "string" ? enc : undefined); };
  const write = res.write, end = res.end;
  res.write = function (c, enc, cb) { count(c, enc); return write.call(this, c, enc, cb); };
  res.end = function (c, enc, cb) { count(c, enc); return end.call(this, c, enc, cb); };
  res.on("close", () => {
    bandwidthGuard.count(bytes, res.getHeader("content-type"));
    if (BW_TALLY.size > 2000) return;
    const key = visitorKind(req.get("user-agent")).kind + " " + bwGroup(req.path);
    const t = BW_TALLY.get(key) || { bytes: 0, n: 0 };
    t.bytes += bytes; t.n += 1;
    BW_TALLY.set(key, t);
  });
  next();
});
app.use(bandwidthGuard.middleware);
// Render stops the old server on every deploy: save the count first.
process.once("SIGTERM", () => {
  setTimeout(() => process.exit(0), 3000).unref();
  bandwidthGuard.flush().then(() => process.exit(0));
});
setInterval(() => {
  if (!BW_TALLY.size) return;
  const rows = [...BW_TALLY.entries()].sort((a, b) => b[1].bytes - a[1].bytes);
  const total = rows.reduce((s, [, t]) => s + t.bytes, 0);
  const byKind = {};
  rows.forEach(([k, t]) => { const kind = k.split(" ")[0]; byKind[kind] = (byKind[kind] || 0) + t.bytes; });
  const mb = (b) => (b / 1048576).toFixed(1) + "MB";
  console.log("[bandwidth] 10 min total " + mb(total) + " | " + bandwidthGuard.summary() + " | by kind: " + Object.entries(byKind).sort((a, b) => b[1] - a[1]).map(([k, b]) => k + " " + mb(b)).join(", "));
  console.log("[bandwidth] top: " + rows.slice(0, 15).map(([k, t]) => k + " " + mb(t.bytes) + " (" + t.n + ")").join(" | "));
  BW_TALLY.clear();
}, 10 * 60 * 1000).unref();

// ── Privacy-safe page hit counter ────────────────────────────────────────────
// Counts GET requests to real pages. Skips bots, assets, and API routes.
// Stores only (page_slug, date, count) — no IP, no user ID, no personal data.
const BOT_PROBE_PATTERNS = [
  /^\/wp-/i, /^\/wordpress/i, /xmlrpc/i, /\.php$/i, /\.asp(x)?$/i,
  /^\/\./, /^\/admin\//i, /^\/cgi-bin/i, /\/actuator/i,
  /\/\.env/i, /\/\.git/i, /\/config\./i, /phpmyadmin/i,
  /\/vendor\//i, /\/boaform/i, /\/telescope/i, /\/debug/i,
  /gravitysmtp/i, /autodiscover/i, /ecp\//i
];
function isBotProbe(path) {
  return BOT_PROBE_PATTERNS.some(function(re){ return re.test(path); });
}
app.use((req, res, next) => {
  if (req.method !== "GET") return next();
  const raw = req.path;
  // Skip bot probes, assets, API routes, non-page files
  if (isBotProbe(raw)) return next();
  // The keep-awake monitor (UptimeRobot, every 5 min) would otherwise add
  // ~288 fake homepage views a day to the admin chart.
  if (/UptimeRobot/i.test(req.get("user-agent") || "")) return next();
  if (raw.startsWith("/api/") || raw.startsWith("/assets/") || raw.startsWith("/auth/")
      || raw.startsWith("/uploads/") || (raw.includes(".") && !raw.endsWith(".html"))) return next();
  const page = raw.replace(/\.html$/, "") || "/";
  pool.query(
    `INSERT INTO page_hits (page, day, hits) VALUES ($1, CURRENT_DATE, 1)
     ON CONFLICT (page, day) DO UPDATE SET hits = page_hits.hits + 1`,
    [page]
  ).catch(() => {});
  // Who opened it: person, Google, Bing, AI crawler or other bot — decided
  // from the User-Agent, which isn't stored; only the kind and a crawler's
  // public name are counted (server/visitor-kind.js).
  const vk = visitorKind(req.get("user-agent"));
  pool.query(
    `INSERT INTO page_hits_by_kind (day, kind, name, hits) VALUES (CURRENT_DATE, $1, $2, 1)
     ON CONFLICT (day, kind, name) DO UPDATE SET hits = page_hits_by_kind.hits + 1`,
    [vk.kind, vk.name]
  ).catch(() => {});
  next();
});

// ── Simple in-memory rate limiter (no external package needed) ────────────────
const _rateBuckets = new Map();
// Each limiter counts only its own requests. These used to share one
// per-IP bucket, so a paper page's burst of /api/paper/oa lookups (one per
// reference) also locked that visitor out of the library, collections and
// citation endpoints for the next minute.
let _rateLimiterSeq = 0;
function rateLimiter(windowMs, max) {
  const scope = ++_rateLimiterSeq;
  return (req, res, next) => {
    const key = `${scope}|${clientIp(req)}`;
    const now = Date.now();
    const cutoff = now - windowMs;
    const hits = (_rateBuckets.get(key) || []).filter(t => t > cutoff);
    if (hits.length >= max) {
      res.setHeader("Retry-After", Math.ceil(windowMs / 1000));
      return res.status(429).json({ error: "Too many requests. Please wait before trying again." });
    }
    hits.push(now);
    _rateBuckets.set(key, hits);
    next();
  };
}
// Purge stale rate-limit buckets every 30 min
setInterval(() => {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const [k, hits] of _rateBuckets.entries()) {
    const fresh = hits.filter(t => t > cutoff);
    if (fresh.length === 0) _rateBuckets.delete(k); else _rateBuckets.set(k, fresh);
  }
}, 30 * 60 * 1000);

// Canonical host + scheme redirects for SEO.
app.use((req, res, next) => {
  if (NODE_ENV !== "production") return next();

  const host = req.headers.host || "";
  const proto = req.headers["x-forwarded-proto"] || (req.secure ? "https" : "http");
  const isHttps = proto === "https";
  const canonicalHost = "scienceecosystem.org";

  if (host && host !== canonicalHost) {
    return res.redirect(301, `https://${canonicalHost}${req.originalUrl}`);
  }
  if (!isHttps) {
    return res.redirect(301, `https://${canonicalHost}${req.originalUrl}`);
  }
  if (req.path === "/index.html") {
    return res.redirect(301, `https://${canonicalHost}/`);
  }
  next();
});

// If DB is unavailable, short-circuit API/auth routes with a clear error.
// /api/openalex is a stateless proxy with no DB dependency, so it's exempt.
app.use((req, res, next) => {
  if (!pool && !req.path.startsWith("/api/openalex") &&
      (req.path.startsWith("/api") || req.path.startsWith("/auth"))) {
    return res.status(503).json({ error: "Database unavailable" });
  }
  return next();
});

/* ---------------------------------
   Postgres (Neon) connection + DDL
----------------------------------*/
const pool = HAS_DATABASE_URL ? new Pool({ connectionString: DATABASE_URL }) : null;
// Idle pooled connections to Neon get dropped by the server/network from
// time to time (ECONNRESET) — pg emits that as an 'error' event on the
// pool, and an unhandled 'error' event crashes the whole Node process.
// The pool itself already recovers by opening a fresh connection on the
// next query; this just stops that recovery from taking the server down
// with it.
pool?.on("error", (err) => {
  console.error("Postgres pool error (connection recovered automatically):", err.message);
});
function assertDb(res) {
  if (pool) return true;
  res.status(503).json({ error: "Database unavailable" });
  return false;
}

async function pgInit() {
  if (!pool) return;
  // Core tables you already had
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      orcid TEXT PRIMARY KEY,
      name TEXT,
      affiliation TEXT,
      bio TEXT,
      keywords TEXT[],
      languages TEXT[],
      links TEXT[],
      visibility TEXT DEFAULT 'public'
    );

    CREATE TABLE IF NOT EXISTS library_items (
      orcid TEXT NOT NULL,
      id TEXT NOT NULL,
      title TEXT NOT NULL,
      PRIMARY KEY (orcid, id),
      CONSTRAINT fk_user FOREIGN KEY (orcid) REFERENCES users(orcid) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sessions (
      sid TEXT PRIMARY KEY,
      data JSONB NOT NULL,
      expires_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS claimed_authors (
      orcid TEXT NOT NULL,
      author_id TEXT NOT NULL,
      verified BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      PRIMARY KEY (orcid, author_id),
      CONSTRAINT fk_user2 FOREIGN KEY (orcid) REFERENCES users(orcid) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS merged_claims (
      orcid TEXT NOT NULL,
      primary_author_id TEXT NOT NULL,
      merged_author_id  TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      PRIMARY KEY (orcid, primary_author_id, merged_author_id),
      CONSTRAINT fk_user3 FOREIGN KEY (orcid) REFERENCES users(orcid) ON DELETE CASCADE
    );

    -- Caches the living-paper resolution for a GitHub repo (see
    -- server/living-paper-cache.js): whether it has an author-committed
    -- evidence.json (optionally CI-verified) or one ScienceEcosystem
    -- generated itself by parsing the repo. Keyed on repo, invalidated by
    -- comparing the branch's current commit sha, not a fixed TTL.
    CREATE TABLE IF NOT EXISTS living_paper_cache (
      repo TEXT PRIMARY KEY,
      tier TEXT NOT NULL,
      sha TEXT,
      branch TEXT,
      evidence JSONB,
      claim_count INTEGER,
      sha_checked_at TIMESTAMP NOT NULL DEFAULT NOW(),
      generated_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);

  // Ensure legacy tables gain newer columns (idempotent)
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS keywords TEXT[]`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS languages TEXT[]`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS links TEXT[]`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS visibility TEXT DEFAULT 'public'`);
  await pool.query(`UPDATE users SET visibility='public' WHERE visibility IS NULL`);
  // External profile links + claimed OpenAlex identity
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS openalex_author_id TEXT`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS google_scholar_url TEXT`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS researchgate_url TEXT`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS semantic_scholar_url TEXT`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS github_url TEXT`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS linkedin_url TEXT`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS twitter_url TEXT`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS wos_url TEXT`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS website_url TEXT`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS affiliations TEXT[] DEFAULT '{}'`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT`);

  // Privacy-safe page hit counters — aggregate only, no personal data, no IP
  await pool.query(`
    CREATE TABLE IF NOT EXISTS page_hits (
      page TEXT NOT NULL,
      day  DATE NOT NULL DEFAULT CURRENT_DATE,
      hits BIGINT NOT NULL DEFAULT 0,
      PRIMARY KEY (page, day)
    )
  `);
  // Same page views split by kind of visitor (since 2026-12-17) — counts only.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS page_hits_by_kind (
      day  DATE NOT NULL DEFAULT CURRENT_DATE,
      kind TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      hits BIGINT NOT NULL DEFAULT 0,
      PRIMARY KEY (day, kind, name)
    )
  `);

  // New: followed authors
  await pool.query(`
    CREATE TABLE IF NOT EXISTS followed_authors (
      orcid TEXT NOT NULL,
      author_id TEXT NOT NULL,
      name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (orcid, author_id),
      CONSTRAINT fk_user_follow FOREIGN KEY (orcid) REFERENCES users(orcid) ON DELETE CASCADE
    );
  `);

  // Followed journals/sources — same shape as followed_authors, mirrored
  // deliberately so it can reuse the exact same "recent works from
  // followed X" client-side aggregation pattern already proven for authors
  // (renderFollowFeed in user-profile.html), just filtered by
  // host_venue.id instead of author.id.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS followed_sources (
      orcid TEXT NOT NULL,
      source_id TEXT NOT NULL,
      name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (orcid, source_id),
      CONSTRAINT fk_user_follow_source FOREIGN KEY (orcid) REFERENCES users(orcid) ON DELETE CASCADE
    );
  `);

  // Scimago (SJR) journal rankings. Scimago has no live public API — this
  // is deliberately populated from their annual CSV/Excel export
  // (scimagojr.com/journalrank.php, "Download data" button), imported via
  // scripts/import-scimago-rankings.js, not fetched per-request. One row
  // per ISSN a journal holds (print/online can differ), all pointing at the
  // same ranking data, so a lookup by either ISSN just works.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS journal_scimago_rankings (
      issn TEXT PRIMARY KEY,
      title TEXT,
      sjr NUMERIC,
      sjr_best_quartile TEXT,
      h_index INTEGER,
      categories TEXT,
      year INTEGER,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  // Personal API tokens — for the MCP server (and any future programmatic
  // access) to authenticate as a user without a browser session cookie.
  // Only the hash is ever stored (sha256 of a high-entropy random token is
  // fine here, unlike bcrypt for human passwords — the token itself IS the
  // entropy, never chosen/reused text). The raw token is shown to the user
  // exactly once at creation time and never recoverable after.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS api_tokens (
      id SERIAL PRIMARY KEY,
      orcid TEXT NOT NULL REFERENCES users(orcid) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      label TEXT,
      scope TEXT NOT NULL DEFAULT 'read',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      last_used_at TIMESTAMPTZ,
      revoked_at TIMESTAMPTZ
    );
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS api_tokens_orcid_idx ON api_tokens(orcid)`);

  // New: collections + collection_items
  await pool.query(`
    CREATE TABLE IF NOT EXISTS collections (
      id SERIAL PRIMARY KEY,
      orcid TEXT NOT NULL,
      name TEXT NOT NULL,
      parent_id INTEGER REFERENCES collections(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS collection_items (
      orcid TEXT NOT NULL,
      collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
      paper_id TEXT NOT NULL,
      PRIMARY KEY (orcid, collection_id, paper_id)
    );
  `);
  await pool.query(`ALTER TABLE collections ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`);

  // Shared/group libraries. collection_items is denormalized on purpose —
  // it used to only be readable by joining against the ADDER's own
  // library_items row (WHERE ci.orcid = li.orcid in /api/library/full
  // below), which meant a collaborator added to someone else's collection
  // could see the collection existed but not the actual papers in it,
  // since those only lived in the owner's private library. Real Zotero
  // groups are a genuinely shared pool of items, not each member's
  // personal copy — these columns let ANY member see full item details
  // regardless of who added it, without needing that item in their own
  // library. /api/library/full's existing personal-library behavior is
  // untouched; this is additive, for the new GET /api/collections/:id/items.
  await pool.query(`ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS title TEXT`);
  await pool.query(`ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS doi TEXT`);
  await pool.query(`ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS year INTEGER`);
  await pool.query(`ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS venue TEXT`);
  await pool.query(`ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS authors TEXT`);
  await pool.query(`ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS openalex_id TEXT`);
  await pool.query(`ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS added_by TEXT`);
  // A shared collection is one pool now, not each member's own tags — the
  // same paper shouldn't appear twice because two different members added
  // it independently. Safe to add: collections have only ever been
  // single-user until this feature, so no existing row can violate it.
  await pool.query(`
    DO $$ BEGIN
      ALTER TABLE collection_items ADD CONSTRAINT collection_items_paper_unique UNIQUE (collection_id, paper_id);
    EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL;
    END $$;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS collection_members (
      collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
      orcid TEXT NOT NULL REFERENCES users(orcid) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'viewer',
      invited_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      accepted_at TIMESTAMPTZ,
      PRIMARY KEY (collection_id, orcid)
    );
  `);
  // Invite links, not email — deliberately. Sending email on the owner's
  // behalf means an email-service dependency and cost; a signed-token link
  // the owner shares however they want (Slack, email themselves, etc.)
  // needs neither, and matches the "minimal collection of personal data"
  // principle in business_plan/technical.tex.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS collection_invites (
      token TEXT PRIMARY KEY,
      collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'viewer',
      created_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      expires_at TIMESTAMPTZ
    );
  `);

  // New: notes
  await pool.query(`
    CREATE TABLE IF NOT EXISTS notes (
      id BIGSERIAL PRIMARY KEY,
      orcid TEXT NOT NULL,
      paper_id TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  // Systematic-review screening in the library (scripts/screening.js).
  // scope = "all" or "c:<collection id>"; stage "ta" = title/abstract,
  // "ft" = full text. Private to the user (not shared with collection members).
  await pool.query(`
    CREATE TABLE IF NOT EXISTS screening_decisions (
      orcid TEXT NOT NULL REFERENCES users(orcid) ON DELETE CASCADE,
      scope TEXT NOT NULL,
      item_id TEXT NOT NULL,
      stage TEXT NOT NULL,
      decision TEXT NOT NULL,
      reason TEXT,
      note TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (orcid, scope, item_id, stage)
    );
    CREATE TABLE IF NOT EXISTS screening_settings (
      orcid TEXT NOT NULL REFERENCES users(orcid) ON DELETE CASCADE,
      scope TEXT NOT NULL,
      data JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (orcid, scope)
    );
  `);

  // Author response field (Stage 2D) — paper author's public note on their own citation record
  await pool.query(`
    CREATE TABLE IF NOT EXISTS author_paper_notes (
      paper_id TEXT NOT NULL,
      orcid TEXT NOT NULL REFERENCES users(orcid) ON DELETE CASCADE,
      note TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (paper_id, orcid)
    );
  `);

  // Library PDFs (user-scoped)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS library_pdfs (
      id BIGSERIAL PRIMARY KEY,
      orcid TEXT NOT NULL REFERENCES users(orcid) ON DELETE CASCADE,
      paper_id TEXT NOT NULL,
      filename TEXT NOT NULL,
      storage_path TEXT NOT NULL,
      file_size BIGINT,
      mime_type TEXT DEFAULT 'application/pdf',
      source TEXT DEFAULT 'upload',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE(orcid, paper_id)
    );
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS library_pdfs_orcid_idx ON library_pdfs(orcid)`);

  // Full-text PDF search — extracted at upload time (see extractAndStorePdfText
  // below), native Postgres FTS rather than a new external service. A
  // GENERATED column keeps search_vector automatically in sync with
  // full_text; nothing has to remember to update it separately.
  await pool.query(`ALTER TABLE library_pdfs ADD COLUMN IF NOT EXISTS full_text TEXT`);
  await pool.query(`
    ALTER TABLE library_pdfs ADD COLUMN IF NOT EXISTS search_vector TSVECTOR
      GENERATED ALWAYS AS (to_tsvector('english', coalesce(full_text, ''))) STORED
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS library_pdfs_search_idx ON library_pdfs USING GIN(search_vector)`);

  // Identity linking status
  await pool.query(`
    CREATE TABLE IF NOT EXISTS identity_links (
      orcid TEXT PRIMARY KEY,
      github BOOLEAN DEFAULT FALSE,
      scholar BOOLEAN DEFAULT FALSE,
      osf BOOLEAN DEFAULT FALSE,
      zenodo BOOLEAN DEFAULT FALSE,
      last_sync TIMESTAMPTZ
    );
  `);

  // Projects + tasks + team
  await pool.query(`
    CREATE TABLE IF NOT EXISTS projects (
      id BIGSERIAL PRIMARY KEY,
      orcid TEXT NOT NULL REFERENCES users(orcid) ON DELETE CASCADE,
      title TEXT NOT NULL,
      summary TEXT,
      stage TEXT DEFAULT 'in-progress',
      last_active TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS projects_orcid_idx ON projects(orcid);
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS project_tasks (
      id BIGSERIAL PRIMARY KEY,
      project_id BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      orcid TEXT NOT NULL,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      assignee TEXT,
      due_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS project_tasks_proj_idx ON project_tasks(project_id);
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS project_team (
      id BIGSERIAL PRIMARY KEY,
      project_id BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      orcid TEXT NOT NULL,
      email TEXT NOT NULL,
      role TEXT DEFAULT 'collaborator',
      invited_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS project_team_proj_idx ON project_team(project_id);
  `);

  // Materials + files
  await pool.query(`
    CREATE TABLE IF NOT EXISTS materials (
      id BIGSERIAL PRIMARY KEY,
      orcid TEXT NOT NULL REFERENCES users(orcid) ON DELETE CASCADE,
      project_id BIGINT REFERENCES projects(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      type TEXT DEFAULT 'material',
      status TEXT DEFAULT 'draft',
      description TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS materials_orcid_idx ON materials(orcid);
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS material_files (
      id BIGSERIAL PRIMARY KEY,
      material_id BIGINT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
      name TEXT,
      url TEXT,
      size BIGINT
    );
    CREATE INDEX IF NOT EXISTS material_files_mat_idx ON material_files(material_id);
  `);

  // Activity stream (user scoped)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS activity_log (
      id BIGSERIAL PRIMARY KEY,
      orcid TEXT NOT NULL REFERENCES users(orcid) ON DELETE CASCADE,
      scope TEXT NOT NULL DEFAULT 'all',
      project_id BIGINT REFERENCES projects(id) ON DELETE CASCADE,
      verb TEXT NOT NULL,
      object TEXT,
      link TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS activity_orcid_idx ON activity_log(orcid);
  `);

  // Extend library_items with cached metadata columns (idempotent)
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS openalex_id  TEXT`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS openalex_url TEXT`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS doi         TEXT`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS year        INTEGER`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS venue       TEXT`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS authors     TEXT`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS cited_by    INTEGER`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS abstract    TEXT`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS pdf_url     TEXT`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS meta_fresh  BOOLEAN DEFAULT FALSE`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS local_pdf_path TEXT`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS zotero_key TEXT`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS zotero_version INTEGER`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS tags TEXT[]`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS notes_raw TEXT`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS collection_ids_zotero TEXT[]`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS annotations JSONB`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS item_type TEXT`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS extra_fields JSONB`);
  // When the item's missing details (volume, pages…) were last looked up —
  // POST /api/items/:id/fill-missing asks at most once a month per item.
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS meta_checked_at TIMESTAMPTZ`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS read_status TEXT`);
  // DOIs are stored bare ("10.1111/geb.12578"). OpenAlex imports used to keep
  // its "https://doi.org/..." form, which citations then prefixed a second
  // time. Idempotent: only touches rows that still carry a prefix.
  await pool.query(`
    UPDATE library_items
       SET doi = NULLIF(btrim(regexp_replace(doi, '^\\s*(doi:\\s*|https?://(dx\\.)?doi\\.org/)', '', 'i')), '')
     WHERE doi ~* '^\\s*(doi:|https?://(dx\\.)?doi\\.org/)'
  `);

  // Standalone PDF annotations — independent of library membership
  await pool.query(`
    CREATE TABLE IF NOT EXISTS pdf_annotations (
      orcid      TEXT NOT NULL REFERENCES users(orcid) ON DELETE CASCADE,
      paper_id   TEXT NOT NULL,
      pdf_url    TEXT,
      data       JSONB NOT NULL DEFAULT '[]',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (orcid, paper_id)
    )
  `);

  // OCR results for scanned PDFs (recognized client-side in the reader).
  // pages: { "<pageNum>": { t: "<page text>", w: [[word, x, y, w, h], ...] } }
  // with x/y/w/h as fractions of the page size, so they survive zoom.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS pdf_ocr (
      orcid      TEXT NOT NULL REFERENCES users(orcid) ON DELETE CASCADE,
      paper_id   TEXT NOT NULL,
      pages      JSONB NOT NULL DEFAULT '{}',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (orcid, paper_id)
    )
  `);
  await pool.query(`ALTER TABLE library_pdfs ADD COLUMN IF NOT EXISTS ocr_applied BOOLEAN NOT NULL DEFAULT FALSE`);
  // OCR text belongs to one specific file. If the PDF is removed or replaced
  // (four different code paths can store one), drop it — otherwise the old
  // file's recognized lines would be laid over a newly attached PDF's pages.
  // Size is compared too because a replacement can reuse the same storage key.
  await pool.query(`
    CREATE OR REPLACE FUNCTION clear_pdf_ocr_on_change() RETURNS trigger AS $$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        DELETE FROM pdf_ocr WHERE orcid = OLD.orcid AND paper_id = OLD.paper_id;
        RETURN OLD;
      END IF;
      IF OLD.storage_path IS DISTINCT FROM NEW.storage_path OR OLD.file_size IS DISTINCT FROM NEW.file_size THEN
        DELETE FROM pdf_ocr WHERE orcid = NEW.orcid AND paper_id = NEW.paper_id;
        -- Search text that came from the OLD file's OCR must go too (native
        -- extraction or a fresh OCR run refills it for the new file).
        IF OLD.ocr_applied THEN NEW.full_text := NULL; END IF;
        NEW.ocr_applied := FALSE;
      END IF;
      RETURN NEW;
    END $$ LANGUAGE plpgsql
  `);
  await pool.query(`DROP TRIGGER IF EXISTS library_pdfs_clear_ocr_upd ON library_pdfs`);
  await pool.query(`CREATE TRIGGER library_pdfs_clear_ocr_upd BEFORE UPDATE ON library_pdfs FOR EACH ROW EXECUTE FUNCTION clear_pdf_ocr_on_change()`);
  await pool.query(`DROP TRIGGER IF EXISTS library_pdfs_clear_ocr_del ON library_pdfs`);
  await pool.query(`CREATE TRIGGER library_pdfs_clear_ocr_del AFTER DELETE ON library_pdfs FOR EACH ROW EXECUTE FUNCTION clear_pdf_ocr_on_change()`);

  // File attachments — any file type, any number per library item (the
  // item's main PDF stays in library_pdfs; this is everything else:
  // supplementary data, Word docs, images, slides, ...). A file dropped on
  // its own becomes a standalone item of type "file", like Zotero.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS library_attachments (
      id           BIGSERIAL PRIMARY KEY,
      orcid        TEXT NOT NULL REFERENCES users(orcid) ON DELETE CASCADE,
      paper_id     TEXT NOT NULL,
      filename     TEXT NOT NULL,
      storage_path TEXT NOT NULL,
      file_size    BIGINT,
      mime_type    TEXT,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS library_attachments_item_idx ON library_attachments(orcid, paper_id)`);

  // Institutional library access (EZproxy / OpenAthens): the user's own
  // proxy link prefix, used client-side to build "Access via your library"
  // links. Private — returned only by /api/me, never on public profiles.
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS library_proxy_prefix TEXT`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS library_name TEXT`);

  // Author-profile problem reports (wrongly attributed works, duplicate
  // profiles, other) and the corrections approved from them, applied as a
  // local overlay on OpenAlex's author data.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS author_reports (
      id              BIGSERIAL PRIMARY KEY,
      orcid           TEXT NOT NULL REFERENCES users(orcid) ON DELETE CASCADE,
      author_id       TEXT NOT NULL,
      report_type     TEXT NOT NULL,
      work_ids        TEXT[] NOT NULL DEFAULT '{}',
      other_author_id TEXT,
      note            TEXT,
      status          TEXT NOT NULL DEFAULT 'pending',
      auto_applied    BOOLEAN NOT NULL DEFAULT FALSE,
      created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
      reviewed_at     TIMESTAMPTZ
    )
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS author_reports_status_idx ON author_reports(status, created_at)`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS author_profile_overrides (
      id         BIGSERIAL PRIMARY KEY,
      author_id  TEXT NOT NULL,
      kind       TEXT NOT NULL,          -- 'exclude_work' | 'merge_author'
      value      TEXT NOT NULL,          -- work id (W…) or other author id (A…)
      report_id  BIGINT REFERENCES author_reports(id) ON DELETE SET NULL,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (author_id, kind, value)
    )
  `);

  // Saved-search alerts. seen_ids = papers already shown for this search
  // (baselined when saved, so alerts start from that moment); new_items =
  // matches not yet marked seen, with enough metadata to list them without
  // another OpenAlex call.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS saved_searches (
      id              BIGSERIAL PRIMARY KEY,
      orcid           TEXT NOT NULL REFERENCES users(orcid) ON DELETE CASCADE,
      query           TEXT NOT NULL,
      baselined       BOOLEAN NOT NULL DEFAULT FALSE,
      seen_ids        TEXT[] NOT NULL DEFAULT '{}',
      new_items       JSONB NOT NULL DEFAULT '[]',
      new_count       INT NOT NULL DEFAULT 0,
      last_checked_at TIMESTAMPTZ,
      last_error      TEXT,
      created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (orcid, query)
    )
  `);

  // Zotero connections + sync log
  await pool.query(`
    CREATE TABLE IF NOT EXISTS zotero_connections (
      orcid TEXT PRIMARY KEY REFERENCES users(orcid) ON DELETE CASCADE,
      zotero_user_id TEXT NOT NULL,
      api_key TEXT NOT NULL,
      last_sync_version INTEGER DEFAULT 0,
      last_synced_at TIMESTAMPTZ,
      sync_enabled BOOLEAN DEFAULT TRUE,
      sync_pdfs BOOLEAN DEFAULT TRUE,
      conflict_resolution TEXT DEFAULT 'zotero_wins'
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS zotero_sync_log (
      id BIGSERIAL PRIMARY KEY,
      orcid TEXT,
      started_at TIMESTAMPTZ,
      finished_at TIMESTAMPTZ,
      items_synced INTEGER,
      errors JSONB
    );
  `);

  // Collections: map Zotero keys (optional)
  await pool.query(`ALTER TABLE collections ADD COLUMN IF NOT EXISTS zotero_key TEXT`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS collections_orcid_zotero_key_idx ON collections(orcid, zotero_key) WHERE zotero_key IS NOT NULL`);

  // Growth tracking — added 2026-05-22
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW()`);
  await pool.query(`ALTER TABLE library_items ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW()`);
}
try {
  await pgInit();
} catch (e) {
  console.error("[db] init failed; continuing without database:", e?.message || e);
}

/* ---------------------------
   Session helpers (persistent)
----------------------------*/
function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax",
    signed: true,
    secure: NODE_ENV === "production",
    path: "/",
    ...(COOKIE_DOMAIN ? { domain: COOKIE_DOMAIN } : {}),
    maxAge: SESSION_MAX_AGE_MS
  };
}
async function setSession(res, payload) {
  const sid = crypto.randomBytes(24).toString("hex");
  const expires = Date.now() + SESSION_MAX_AGE_MS;
  await pool.query(
    `INSERT INTO sessions (sid, data, expires_at)
     VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (sid) DO UPDATE SET data = EXCLUDED.data, expires_at = EXCLUDED.expires_at`,
    [sid, JSON.stringify(payload), expires]
  );
  res.cookie("sid", sid, cookieOptions());
}
async function getSession(req) {
  const sid = req.signedCookies?.sid;
  if (!sid) return null;
  const { rows } = await pool.query(`SELECT data, expires_at FROM sessions WHERE sid = $1`, [sid]);
  if (!rows.length) return null;
  const row = rows[0];
  if (Number(row.expires_at) < Date.now()) {
    await pool.query(`DELETE FROM sessions WHERE sid = $1`, [sid]);
    return null;
  }
  return typeof row.data === "string" ? JSON.parse(row.data) : row.data;
}
async function clearSession(req, res) {
  const sid = req.signedCookies?.sid;
  if (sid) await pool.query(`DELETE FROM sessions WHERE sid = $1`, [sid]);
  res.clearCookie("sid", cookieOptions());
}
// Expired session sweep every 12 h
setInterval(() => pool.query(`DELETE FROM sessions WHERE expires_at < $1`, [Date.now()]).catch(()=>{}), 12 * 60 * 60 * 1000);

// ── Sliding session middleware ─────────────────────────────────────────────────
// If < half the TTL remains, extend the session automatically — user never needs
// to re-login as long as they use the site at least once every 45 days.
app.use(async (req, res, next) => {
  const sid = req.signedCookies?.sid;
  if (!sid) return next();
  try {
    const { rows } = await pool.query(`SELECT expires_at FROM sessions WHERE sid = $1`, [sid]);
    if (!rows.length) return next();
    const remaining = Number(rows[0].expires_at) - Date.now();
    if (remaining > 0 && remaining < SESSION_MAX_AGE_MS / 2) {
      const newExpires = Date.now() + SESSION_MAX_AGE_MS;
      await pool.query(`UPDATE sessions SET expires_at = $1 WHERE sid = $2`, [newExpires, sid]);
      res.cookie("sid", sid, cookieOptions());
    }
  } catch (_) {}
  next();
});

function requireAuth(req, res) {
  return getSession(req).then(sess => {
    if (!sess) { res.status(401).json({ error: "Not signed in" }); return null; }
    return sess;
  });
}

/* ------------
   SQL helpers
-------------*/
const USER_COLS = `orcid, name, affiliation, affiliations, bio, keywords, languages, links, visibility,
  openalex_author_id, google_scholar_url, researchgate_url, semantic_scholar_url,
  github_url, linkedin_url, twitter_url, wos_url, website_url, avatar_url`;

// Parses ORCID's public v3.0 /record response into the subset of fields we
// can prefill. Shared by the OAuth login callback (free — same fetch it
// already makes) and the explicit "Import from ORCID" settings button.
// Field paths verified 2026-06-21 against a real record (pub.orcid.org).
const ORCID_URL_NAME_MAP = [
  [/github/i, "github_url"],
  [/linkedin/i, "linkedin_url"],
  [/google scholar|^scholar$|scholar\.google/i, "google_scholar_url"],
  [/researchgate/i, "researchgate_url"],
  [/semantic ?scholar/i, "semantic_scholar_url"],
  [/web of science|^wos$|clarivate/i, "wos_url"],
  [/twitter|^x$/i, "twitter_url"],
];
const ORCID_URL_HOST_MAP = [
  [/github\.com/i, "github_url"],
  [/linkedin\.com/i, "linkedin_url"],
  [/scholar\.google/i, "google_scholar_url"],
  [/researchgate\.net/i, "researchgate_url"],
  [/semanticscholar\.org/i, "semantic_scholar_url"],
  [/webofscience\.com|clarivate\.com/i, "wos_url"],
  [/twitter\.com|x\.com/i, "twitter_url"],
];

function parseOrcidRecord(rec) {
  const person = rec?.person;
  const given  = person?.name?.["given-names"]?.value || "";
  const family = person?.name?.["family-name"]?.value || "";
  const credit = person?.name?.["credit-name"]?.value || "";
  const name = (credit || `${given} ${family}`).trim() || null;

  const bio = person?.biography?.content?.trim() || null;

  const keywords = (person?.keywords?.keyword || [])
    .map(k => k?.content?.trim()).filter(Boolean);

  const urls = {};
  for (const ru of (person?.["researcher-urls"]?.["researcher-url"] || [])) {
    const value = String(ru?.url?.value || "").trim();
    if (!/^https?:\/\/[^\s"'<>]+$/i.test(value)) continue; // web links only (no javascript: etc.)
    const urlName = ru?.["url-name"] || "";
    let field = ORCID_URL_NAME_MAP.find(([re]) => re.test(urlName))?.[1];
    if (!field) field = ORCID_URL_HOST_MAP.find(([re]) => re.test(value))?.[1];
    if (!field) field = "website_url"; // catch-all
    if (!urls[field]) urls[field] = value; // first match per field wins
  }

  const empGroups = rec?.["activities-summary"]?.employments?.["affiliation-group"] || [];
  const affiliations = empGroups
    .map(g => g?.summaries?.[0]?.["employment-summary"]?.organization?.name)
    .filter(Boolean);
  const affiliation = affiliations[0] || null;

  return { name, bio, keywords, affiliation, affiliations, ...urls };
}

async function upsertUser({ orcid, name, affiliation, affiliations = null, bio = null, keywords = null, languages = null, links = null, visibility = null,
  google_scholar_url = null, researchgate_url = null, semantic_scholar_url = null,
  github_url = null, linkedin_url = null, twitter_url = null, wos_url = null, website_url = null }) {
  await pool.query(
    `INSERT INTO users (orcid, name, affiliation, affiliations, bio, keywords, languages, links, visibility,
       google_scholar_url, researchgate_url, semantic_scholar_url, github_url, linkedin_url, twitter_url, wos_url, website_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
     ON CONFLICT (orcid) DO UPDATE SET
       name = COALESCE(users.name, EXCLUDED.name),
       affiliation = COALESCE(users.affiliation, EXCLUDED.affiliation),
       affiliations = COALESCE(users.affiliations, EXCLUDED.affiliations),
       bio = COALESCE(users.bio, EXCLUDED.bio),
       keywords = COALESCE(users.keywords, EXCLUDED.keywords),
       languages = COALESCE(users.languages, EXCLUDED.languages),
       links = COALESCE(users.links, EXCLUDED.links),
       visibility = COALESCE(users.visibility, EXCLUDED.visibility),
       google_scholar_url = COALESCE(users.google_scholar_url, EXCLUDED.google_scholar_url),
       researchgate_url = COALESCE(users.researchgate_url, EXCLUDED.researchgate_url),
       semantic_scholar_url = COALESCE(users.semantic_scholar_url, EXCLUDED.semantic_scholar_url),
       github_url = COALESCE(users.github_url, EXCLUDED.github_url),
       linkedin_url = COALESCE(users.linkedin_url, EXCLUDED.linkedin_url),
       twitter_url = COALESCE(users.twitter_url, EXCLUDED.twitter_url),
       wos_url = COALESCE(users.wos_url, EXCLUDED.wos_url),
       website_url = COALESCE(users.website_url, EXCLUDED.website_url)`,
    [orcid, name, affiliation, affiliations, bio, keywords, languages, links, visibility,
     google_scholar_url, researchgate_url, semantic_scholar_url, github_url, linkedin_url, twitter_url, wos_url, website_url]
  );
}
async function getUser(orcid) {
  const { rows } = await pool.query(
    `SELECT ${USER_COLS} FROM users WHERE orcid = $1`, [orcid]
  );
  return rows[0] || null;
}
async function updateProfile(orcid, payload) {
  const {
    name, affiliation, affiliations, bio, keywords, languages, links, visibility,
    openalex_author_id, google_scholar_url, researchgate_url, semantic_scholar_url,
    github_url, linkedin_url, twitter_url, wos_url, website_url
  } = payload;
  const { rowCount, rows } = await pool.query(
    `UPDATE users SET
      name=$2, affiliation=$3, affiliations=$4, bio=$5, keywords=$6, languages=$7, links=$8, visibility=$9,
      openalex_author_id=$10, google_scholar_url=$11, researchgate_url=$12,
      semantic_scholar_url=$13, github_url=$14, linkedin_url=$15, twitter_url=$16, wos_url=$17, website_url=$18
     WHERE orcid=$1
     RETURNING ${USER_COLS}`,
    [orcid, name, affiliation, affiliations, bio, keywords, languages, links, visibility,
     openalex_author_id, google_scholar_url, researchgate_url, semantic_scholar_url,
     github_url, linkedin_url, twitter_url, wos_url, website_url]
  );
  if (rowCount) return rows[0];
  await upsertUser({ orcid, name, affiliation, bio, keywords, languages, links, visibility });
  return payload;
}
async function libraryList(orcid) {
  const { rows } = await pool.query(
    `SELECT id, title, doi, openalex_id
     FROM library_items WHERE orcid = $1 ORDER BY title`,
    [orcid]
  );
  return rows;
}
async function libraryAdd(orcid, id, title) {
  await pool.query(
    `INSERT INTO library_items (orcid, id, title)
     VALUES ($1, $2, $3)
     ON CONFLICT (orcid, id) DO NOTHING`,
    [orcid, id, title]
  );
}
async function libraryDel(orcid, id) {
  await pool.query(`DELETE FROM library_items WHERE orcid = $1 AND id = $2`, [orcid, id]);
  await deleteItemAttachments(orcid, id);
}
async function libraryClear(orcid) {
  await pool.query(`DELETE FROM library_items WHERE orcid = $1`, [orcid]);
  await deleteItemAttachments(orcid, null);
}

// Claims/Merges
async function claimsList(orcid) {
  const claims = await pool.query(
    `SELECT author_id, verified, EXTRACT(EPOCH FROM created_at)::bigint AS created_at
     FROM claimed_authors WHERE orcid=$1 ORDER BY created_at DESC`, [orcid]);
  const merges = await pool.query(
    `SELECT primary_author_id, merged_author_id, EXTRACT(EPOCH FROM created_at)::bigint AS created_at
     FROM merged_claims WHERE orcid=$1 ORDER BY created_at DESC`, [orcid]);
  return { claims: claims.rows, merges: merges.rows };
}
async function claimAdd(orcid, author_id) {
  await pool.query(
    `INSERT INTO claimed_authors (orcid, author_id, verified)
     VALUES ($1, $2, FALSE)
     ON CONFLICT (orcid, author_id) DO NOTHING`,
    [orcid, author_id]
  );
}
async function claimDel(orcid, author_id) {
  await pool.query(`DELETE FROM claimed_authors WHERE orcid=$1 AND author_id=$2`, [orcid, author_id]);
}

// All OpenAlex author IDs associated with a user: primary (users.openalex_author_id),
// extra claims (claimed_authors), and merged IDs (merged_claims) — combines the three
// sources kept separate elsewhere in the schema.
async function getUserAuthorIds(orcid) {
  const ids = new Set();
  const { rows: userRows } = await pool.query(`SELECT openalex_author_id FROM users WHERE orcid=$1`, [orcid]);
  if (userRows[0]?.openalex_author_id) ids.add(userRows[0].openalex_author_id.trim());
  const { rows: claimRows } = await pool.query(`SELECT author_id FROM claimed_authors WHERE orcid=$1`, [orcid]);
  claimRows.forEach(r => ids.add(r.author_id.trim()));
  const { rows: mergeRows } = await pool.query(`SELECT merged_author_id FROM merged_claims WHERE orcid=$1`, [orcid]);
  mergeRows.forEach(r => ids.add(r.merged_author_id.trim()));
  return [...ids].filter(Boolean);
}

// Verifies a user is an author of a given OpenAlex paper, by checking their claimed
// author IDs against the paper's authorships. Always re-verified server-side — never
// trust a client-supplied "I'm the author" flag.
async function isAuthorOfPaper(orcid, paperId) {
  const authorIds = await getUserAuthorIds(orcid);
  if (!authorIds.length) return false;
  const tail = String(paperId).replace(/^https?:\/\/openalex\.org\//i, "");
  let work;
  try {
    work = await fetchJSONTimeout(
      `https://api.openalex.org/works/${encodeURIComponent(tail)}?select=authorships`,
      { headers: { "User-Agent": "ScienceEcosystem/1.0 (mailto:info@scienceecosystem.org)" } }, 8000
    );
  } catch {
    return false;
  }
  const paperAuthorTails = (work?.authorships || [])
    .map(a => a.author?.id ? a.author.id.replace(/^https?:\/\/openalex\.org\//i, "") : null)
    .filter(Boolean);
  const userTails = authorIds.map(id => id.replace(/^https?:\/\/openalex\.org\//i, ""));
  return userTails.some(t => paperAuthorTails.includes(t));
}

// Follows
async function followsList(orcid) {
  const { rows } = await pool.query(
    `SELECT author_id, name, EXTRACT(EPOCH FROM created_at)::bigint AS created_at
     FROM followed_authors WHERE orcid=$1 ORDER BY created_at DESC`,
    [orcid]
  );
  return rows;
}
async function followAdd(orcid, author_id, name) {
  await pool.query(
    `INSERT INTO followed_authors (orcid, author_id, name)
     VALUES ($1, $2, $3)
     ON CONFLICT (orcid, author_id) DO UPDATE SET name = EXCLUDED.name`,
    [orcid, author_id, name]
  );
}
async function followDel(orcid, author_id) {
  await pool.query(`DELETE FROM followed_authors WHERE orcid=$1 AND author_id=$2`, [orcid, author_id]);
}

// Followed journals/sources — same shape and same ON CONFLICT upsert
// pattern as the author-follow functions above.
async function followedSourcesList(orcid) {
  const { rows } = await pool.query(
    `SELECT source_id, name, EXTRACT(EPOCH FROM created_at)::bigint AS created_at
     FROM followed_sources WHERE orcid=$1 ORDER BY created_at DESC`,
    [orcid]
  );
  return rows;
}
async function followedSourceAdd(orcid, source_id, name) {
  await pool.query(
    `INSERT INTO followed_sources (orcid, source_id, name)
     VALUES ($1, $2, $3)
     ON CONFLICT (orcid, source_id) DO UPDATE SET name = EXCLUDED.name`,
    [orcid, source_id, name]
  );
}
async function followedSourceDel(orcid, source_id) {
  await pool.query(`DELETE FROM followed_sources WHERE orcid=$1 AND source_id=$2`, [orcid, source_id]);
}
async function mergeAdd(orcid, primary_id, merged_id) {
  await pool.query(
    `INSERT INTO merged_claims (orcid, primary_author_id, merged_author_id)
     VALUES ($1, $2, $3)
     ON CONFLICT DO NOTHING`,
    [orcid, primary_id, merged_id]
  );
}
async function mergeDel(orcid, primary_id, merged_id) {
  await pool.query(
    `DELETE FROM merged_claims WHERE orcid=$1 AND primary_author_id=$2 AND merged_author_id=$3`,
    [orcid, primary_id, merged_id]
  );
}

// Identity links
async function getIdentity(orcid) {
  const { rows } = await pool.query(
    `INSERT INTO identity_links (orcid)
     VALUES ($1)
     ON CONFLICT (orcid) DO NOTHING
     RETURNING orcid, github, scholar, osf, zenodo, last_sync`,
    [orcid]
  );
  if (rows[0]) return rows[0];
  const existing = await pool.query(
    `SELECT orcid, github, scholar, osf, zenodo, last_sync FROM identity_links WHERE orcid=$1`,
    [orcid]
  );
  return existing.rows[0] || { orcid, github:false, scholar:false, osf:false, zenodo:false, last_sync:null };
}

async function setIdentityField(orcid, field, value) {
  const allowed = ["github","scholar","osf","zenodo"];
  if (!allowed.includes(field)) throw new Error("Invalid identity field");
  await pool.query(
    `INSERT INTO identity_links (orcid, ${field})
     VALUES ($1, $2)
     ON CONFLICT (orcid) DO UPDATE SET ${field} = EXCLUDED.${field}`,
    [orcid, !!value]
  );
}

async function markIdentitySync(orcid) {
  await pool.query(
    `INSERT INTO identity_links (orcid, last_sync)
     VALUES ($1, now())
     ON CONFLICT (orcid) DO UPDATE SET last_sync = now()`,
    [orcid]
  );
}

// Projects + tasks + activity
async function ownedProject(orcid, projectId) {
  const { rows } = await pool.query(
    `SELECT id, orcid, title, summary, stage, last_active
     FROM projects WHERE id=$1 AND orcid=$2`,
    [Number(projectId), orcid]
  );
  return rows[0] || null;
}

async function touchProject(projectId) {
  await pool.query(`UPDATE projects SET last_active = now() WHERE id=$1`, [Number(projectId)]);
}

async function countOpenTasks(projectId) {
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS open_tasks FROM project_tasks WHERE project_id=$1 AND status NOT IN ('done','closed','completed')`,
    [Number(projectId)]
  );
  return rows[0]?.open_tasks ?? 0;
}

async function logActivity(orcid, { scope = "all", project_id = null, verb, object, link = null }) {
  if (!verb) return;
  await pool.query(
    `INSERT INTO activity_log (orcid, scope, project_id, verb, object, link)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [orcid, scope, project_id ? Number(project_id) : null, verb, object || null, link || null]
  );
}

// Materials
async function ownedMaterial(orcid, materialId) {
  const { rows } = await pool.query(
    `SELECT id, orcid, project_id, title, type, status, description, updated_at FROM materials WHERE id=$1 AND orcid=$2`,
    [Number(materialId), orcid]
  );
  return rows[0] || null;
}

/* -----------------------------
   External APIs (OpenAlex/OA)
------------------------------*/
const OPENALEX = process.env.OPENALEX_BASE || "https://api.openalex.org";
const OPENALEX_API_KEY = process.env.OPENALEX_API_KEY || "";
const OPENALEX_MAILTO = process.env.OPENALEX_MAILTO || "info@scienceecosystem.org";
const OPENALEX_TIMEOUT_MS = Number(process.env.OPENALEX_TIMEOUT_MS) || 10000;
const UNPAYWALL_EMAIL = "scienceecosystem@icloud.com";
const OA_CACHE = new BoundedCache({ name: "oa", maxEntries: 3000, maxBytes: 12 * 1024 * 1024 });
const OA_TTL_MS = 24 * 60 * 60 * 1000;

async function fetchJSON(url) {
  const r = await fetch(url, { headers: { "Accept": "application/json" } });
  if (!r.ok) throw new Error(`${r.status} ${await r.text().catch(()=>r.statusText)}`);
  return r.json();
}
function cacheGet(key) {
  if (!key) return null;
  const entry = OA_CACHE.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    OA_CACHE.delete(key);
    return null;
  }
  return entry.value || null;
}
function cacheSet(key, value) {
  if (!key) return;
  OA_CACHE.set(key, { value, expiresAt: Date.now() + OA_TTL_MS });
}
function normalizeDoi(raw) {
  if (!raw) return "";
  return String(raw)
    .trim()
    .replace(/^doi:\s*/i, "")
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .trim();
}
function normalizeOpenAlexId(raw) {
  if (!raw) return "";
  return String(raw).trim().replace(/^https?:\/\/openalex\.org\//i, "");
}
async function fetchWithTimeout(url, options = {}, timeoutMs = 5000) {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(t);
  }
}
async function fetchJSONTimeout(url, options = {}, timeoutMs = 5000) {
  const r = await fetchWithTimeout(url, { ...options, headers: { "Accept": "application/json", ...(options.headers || {}) } }, timeoutMs);
  if (!r.ok) throw new Error(`${r.status} ${await r.text().catch(()=>r.statusText)}`);
  return r.json();
}

// Simple HTML link extractor for known code/data hosts
function extractLinks(html) {
  const links = [];
  const re = /href=["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    links.push(m[1]);
  }
  const allow = [
    "github.com","gitlab.com","bitbucket.org","zenodo.org","figshare.com","figshare.com",
    "osf.io","dataverse","dryad","codeocean","kaggle.com"
  ];
  return links.filter(h=>{
    try {
      const u = new URL(h, "https://example.com");
      return allow.some(a=>u.hostname.includes(a));
    } catch(_){ return false; }
  });
}
function invertAbstract(idx){
  const words = [];
  Object.keys(idx||{}).forEach(word => {
    for (const pos of idx[word]) words[pos] = word;
  });
  return words.join(" ");
}
function oaItemType(work) {
  const t = String(work.type || "").toLowerCase();
  const srcType = String(work.primary_location?.source?.type || "").toLowerCase();
  if (t === "article" && srcType === "conference") return "conference-paper";
  const map = {
    "article": "journal-article",
    "journal-article": "journal-article",
    "review": "review",
    "book-chapter": "book-chapter",
    "book": "book",
    "monograph": "book",
    "conference-paper": "conference-paper",
    "proceedings-article": "conference-paper",
    "preprint": "preprint",
    "dataset": "dataset",
    "dissertation": "dissertation",
    "thesis": "dissertation",
    "report": "report",
    "letter": "letter",
    "editorial": "editorial",
  };
  return map[t] || "other";
}

function oaExtraFields(work, itemType) {
  const extra = {};
  const b = work.biblio || {};
  if (b.volume) extra.volume = b.volume;
  if (b.issue) extra.issue = b.issue;
  if (b.first_page) {
    extra.pages = b.last_page && b.last_page !== b.first_page
      ? `${b.first_page}–${b.last_page}` : b.first_page;
  }
  const src = work.primary_location?.source || work.host_venue || {};
  if (src.issn_l) extra.issn = src.issn_l;
  const pub = src.publisher || src.host_organization_name || null;
  if (pub) extra.publisher = pub;
  const arxivRaw = work.ids?.arxiv || "";
  const arxivId = arxivRaw.replace(/^https?:\/\/arxiv\.org\/abs\//i, "");
  if (arxivId) extra.arxiv_id = arxivId;
  const isbn = Array.isArray(work.ids?.isbn) ? work.ids.isbn[0] : (work.ids?.isbn || null);
  if (isbn) extra.isbn = isbn;
  if (itemType === "conference-paper") {
    extra.conference = src.display_name || null;
  }
  if (itemType === "preprint") {
    extra.repository = src.display_name || (arxivId ? "arXiv" : null);
  }
  if (itemType === "dissertation") {
    const inst = work.authorships?.[0]?.institutions?.[0]?.display_name || src.display_name || null;
    if (inst) extra.institution = inst;
  }
  return Object.keys(extra).length ? extra : null;
}

async function hydrateWorkMeta(idTail) {
  const work = await fetchJSON(`${OPENALEX}/works/${encodeURIComponent(idTail)}`);

  // DOI → Unpaywall
  const doi = work.doi || work?.ids?.doi || null;
  let pdf_url = null;
  if (doi) {
    try {
      const doiClean = String(doi).replace(/^doi:/i,"");
      const up = await fetchJSON(`https://api.unpaywall.org/v2/${encodeURIComponent(doiClean)}?email=${encodeURIComponent(UNPAYWALL_EMAIL)}`);
      const best = up.best_oa_location || null;
      pdf_url = best?.url_for_pdf || best?.url || null;
    } catch(_) {}
  }

  const authors = (work.authorships || [])
    .map(a => a?.author?.display_name)
    .filter(Boolean).join(", ");

  const venue = work?.host_venue?.display_name || work?.primary_location?.source?.display_name || null;
  const item_type = oaItemType(work);
  const extra_fields = oaExtraFields(work, item_type);

  return {
    openalex_id: idTail,
    openalex_url: work.id,
    doi: doi ? normalizeDoi(doi) : null,
    title: work.display_name || work.title || "Untitled",
    year: work.publication_year ?? null,
    venue,
    authors,
    cited_by: work.cited_by_count ?? 0,
    abstract: work.abstract_inverted_index ? invertAbstract(work.abstract_inverted_index) : null,
    pdf_url,
    item_type,
    extra_fields,
    meta_fresh: true
  };
}

/* -----------------------------
   Zotero sync helpers
------------------------------*/
const ZOTERO_BASE = "https://api.zotero.org";
const ZOTERO_UA = "ScholarsEdge/1.0 (https://scienceecosystem.org)";

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function zoteroFetch(url, apiKey, options = {}, attempt = 0) {
  const maxAttempts = 5;
  const opts = {
    ...options,
    headers: {
      "Zotero-API-Key": apiKey,
      "User-Agent": ZOTERO_UA,
      ...(options.headers || {})
    }
  };
  const res = await fetchWithTimeout(url, opts, 10000);
  if (res.status === 429 && attempt < maxAttempts) {
    const retryAfter = Number(res.headers.get("Retry-After")) || Math.min(2 ** attempt, 30);
    await sleep(retryAfter * 1000);
    return zoteroFetch(url, apiKey, options, attempt + 1);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Zotero ${res.status}: ${text || res.statusText}`);
  }
  return res;
}

// Item types and fields, shared with the browser (scripts/item-schema.js —
// Zotero's schema). Plain script setting globalThis.SE_ITEM_SCHEMA; run in
// its own context so the server and the library page read one list.
const ITEM_SCHEMA = (() => {
  const ctx = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "scripts", "item-schema.js"), "utf8"), ctx);
  return ctx.SE_ITEM_SCHEMA;
})();

function zoteroItemToLibrary(item) {
  const data = item?.data || {};
  const doi = normalizeDoi(data.DOI || "");
  const type = ITEM_SCHEMA.FROM_ZOTERO[data.itemType] || null;
  const t = ITEM_SCHEMA.TYPES[type] || ITEM_SCHEMA.TYPES["journal-article"];
  const dateStr = String(data.date || data.dateDecided || data.dateEnacted || data.issueDate || "");
  const yearMatch = dateStr.match(/\b(1[5-9]|20)\d{2}\b/);
  const url = String(data.url || "").trim();
  const isOpenAlexUrl = url.includes("openalex.org");
  const tags = Array.isArray(data.tags) ? data.tags.map(t => t?.tag).filter(Boolean) : [];

  // Creators: the type's main role (author, presenter, inventor …) → authors;
  // editors, translators, series editors, book authors, recipients,
  // interviewers, contributors → their own fields, like Zotero's Info pane.
  const creators = Array.isArray(data.creators) ? data.creators : [];
  const nameOf = (c) => c.name || [c.firstName, c.lastName].filter(Boolean).join(" ").trim();
  const roleByZotero = {};
  for (const [k, r] of Object.entries(ITEM_SCHEMA.ROLES)) roleByZotero[r[1]] = k;
  const main = [], roles = {};
  for (const c of creators) {
    const n = nameOf(c); if (!n) continue;
    const ct = c.creatorType || "author";
    const role = ct !== t.creator[1] ? roleByZotero[ct] : null;
    if (role) (roles[role] = roles[role] || []).push(n);
    else if (ct === t.creator[1] || ct === "author") main.push(n);
  }
  const authors = (main.length ? main : creators.map(nameOf).filter(Boolean)).join(", ");

  const extra = zoteroExtraFields(data, type, t);
  for (const [k, list] of Object.entries(roles)) extra[k] = list.join(", ");
  const venueField = t.venue ? t.venue[1] : null;
  const venue = (venueField && data[venueField]) || data.publicationTitle || data.bookTitle || data.proceedingsTitle
    || data.websiteTitle || data.conferenceName || null;

  return {
    id: doi ? `doi:${doi}` : `zotero:${item.key}`,
    title: data.title || data.caseName || data.nameOfAct || data.subject || data.shortTitle || "Untitled",
    openalex_url: isOpenAlexUrl ? url : null,
    pdf_url: !isOpenAlexUrl && url ? url : null,
    doi: doi || null,
    year: yearMatch ? Number(yearMatch[0]) : null,
    venue: venue ? String(venue).trim() || null : null,
    authors: authors || null,
    abstract: data.abstractNote || null,
    tags,
    zotero_key: item.key,
    zotero_version: item.version || null,
    collection_ids_zotero: Array.isArray(data.collections) ? data.collections : [],
    item_type: type,
    extra_fields: Object.keys(extra).length ? extra : null,
  };
}

// Every Zotero field we have a place for → our extra_fields keys (the
// type's own Zotero field names; Zotero gives an item only its type's fields).
function zoteroExtraFields(data, type, t) {
  const pick = (v) => { const s = String(v ?? "").trim(); return s || null; };
  const extra = {};
  const typeKeys = new Set(ITEM_SCHEMA.fieldsOf(type || "journal-article").map(f => f.key));
  for (const [key, def] of Object.entries(ITEM_SCHEMA.FIELDS)) {
    if (key === "date" && !typeKeys.has("date")) continue; // the year column covers it
    for (const zf of def[1]) {
      if (t.venue && zf === t.venue[1]) continue;         // that's the venue
      if (zf === "url" && !pick(data.url)) continue;
      const v = pick(data[zf]);
      if (v) { extra[key] = key === "accessed" ? v.slice(0, 10) : v; break; }
    }
  }
  return extra;
}

// SQL for "fill in extra_fields": keys from `incoming` are added, but a key
// the item already has with a non-empty value stays as it is (the user's own
// edits always win). NULL-safe on both sides.
function MERGE_EXTRA_SQL(incoming, current = "extra_fields") {
  return `(COALESCE(${incoming}::jsonb, '{}'::jsonb) || COALESCE((SELECT jsonb_object_agg(k, v) FROM jsonb_each(COALESCE(${current}, '{}'::jsonb)) AS e(k, v) WHERE v <> '""'::jsonb AND v <> 'null'::jsonb), '{}'::jsonb))`;
}

async function ensureZoteroCollections(orcid, zoteroUserId, apiKey) {
  // Paginate — Zotero caps /collections at 100 per page. Without this, deep
  // trees lose collections past the first page, and any child whose parent
  // fell outside that page gets flattened to top-level (parent_id=null).
  const collections = [];
  let start = 0;
  const pageSize = 100;
  while (true) {
    const res = await zoteroFetch(`${ZOTERO_BASE}/users/${zoteroUserId}/collections?limit=${pageSize}&start=${start}`, apiKey);
    const page = await res.json();
    if (!Array.isArray(page) || !page.length) break;
    collections.push(...page);
    if (page.length < pageSize) break;
    start += pageSize;
  }
  if (!collections.length) return new Map();

  // First pass: ensure each collection row exists
  for (const c of collections) {
    const key = c?.key;
    if (!key) continue;
    const name = c?.data?.name || "Untitled";
    await pool.query(
      `INSERT INTO collections (orcid, name, parent_id, zotero_key)
       VALUES ($1, $2, NULL, $3)
       ON CONFLICT (orcid, zotero_key) WHERE zotero_key IS NOT NULL DO UPDATE SET name = EXCLUDED.name`,
      [orcid, name, key]
    );
  }

  const { rows } = await pool.query(
    `SELECT id, zotero_key FROM collections WHERE orcid=$1 AND zotero_key IS NOT NULL`,
    [orcid]
  );
  const map = new Map(rows.map(r => [r.zotero_key, r.id]));

  // Second pass: update parents
  for (const c of collections) {
    const key = c?.key;
    if (!key) continue;
    const parentKey = c?.data?.parentCollection || null;
    const parentId = parentKey ? map.get(parentKey) || null : null;
    await pool.query(
      `UPDATE collections SET parent_id=$1 WHERE orcid=$2 AND zotero_key=$3`,
      [parentId, orcid, key]
    );
  }
  return map;
}

async function syncZoteroForUser(orcid) {
  const startedAt = new Date();
  const errors = [];
  let itemsSynced = 0;
  const conn = await pool.query(
    `SELECT zotero_user_id, api_key, last_sync_version, sync_enabled, sync_pdfs
     FROM zotero_connections WHERE orcid=$1`,
    [orcid]
  );
  if (!conn.rowCount) return { synced: 0, errors: ["No Zotero connection"] };
  const { zotero_user_id: zid, api_key: apiKey, last_sync_version: lastVersion, sync_enabled, sync_pdfs } = conn.rows[0];
  if (!sync_enabled) return { synced: 0, errors: ["Sync disabled"] };

  try {
    // Paginate through all changed item keys — Zotero returns max 100 per page
    const allVersions = {};
    let newVersion = Number(lastVersion || 0);
    let start = 0;
    const pageSize = 100;
    while (true) {
      const versionsRes = await zoteroFetch(
        `${ZOTERO_BASE}/users/${zid}/items?since=${Number(lastVersion || 0)}&format=versions&limit=${pageSize}&start=${start}`,
        apiKey
      );
      const page = await versionsRes.json();
      const pageKeys = Object.keys(page || {});
      Object.assign(allVersions, page);
      const lastModified = Number(versionsRes.headers.get("Last-Modified-Version"));
      if (lastModified) newVersion = lastModified;
      const total = Number(versionsRes.headers.get("Total-Results") || 0);
      start += pageSize;
      if (pageKeys.length < pageSize || start >= total) break;
    }
    const changedKeys = Object.keys(allVersions);

    const collectionMap = await ensureZoteroCollections(orcid, zid, apiKey);
    const zoteroCollectionIds = Array.from(collectionMap.values());

    const batches = [];
    for (let i = 0; i < changedKeys.length; i += 25) {
      batches.push(changedKeys.slice(i, i + 25));
    }

    for (const batch of batches) {
      const fetched = await Promise.all(batch.map(async (key) => {
        try {
          const itemRes = await zoteroFetch(`${ZOTERO_BASE}/users/${zid}/items/${key}`, apiKey);
          return await itemRes.json();
        } catch (e) {
          errors.push(`Item ${key}: ${e.message}`);
          return null;
        }
      }));

      for (const item of fetched.filter(Boolean)) {
        if (item?.data?.itemType === "attachment" || item?.data?.itemType === "note") {
          continue;
        }
        // Each item is isolated in its own try/catch so one bad record
        // (bad data, transient DB/network error) can't abort the rest of
        // the sync — without this, a single failure mid-batch silently
        // stopped everything after it.
        try {
          const mapped = zoteroItemToLibrary(item);
          await pool.query(
            `INSERT INTO library_items (
              orcid, id, title, openalex_url, doi, year, venue, authors, abstract, pdf_url,
              zotero_key, zotero_version, last_synced_at, tags, notes_raw, collection_ids_zotero, meta_fresh, deleted_at,
              item_type, extra_fields
            )
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,now(),$13,$14,$15,TRUE,NULL,$16,$17::jsonb)
             ON CONFLICT (orcid, id) DO UPDATE SET
               title=EXCLUDED.title,
               openalex_url=EXCLUDED.openalex_url,
               doi=EXCLUDED.doi,
               year=EXCLUDED.year,
               venue=EXCLUDED.venue,
               authors=EXCLUDED.authors,
               abstract=EXCLUDED.abstract,
               pdf_url=EXCLUDED.pdf_url,
               zotero_key=EXCLUDED.zotero_key,
               zotero_version=EXCLUDED.zotero_version,
               last_synced_at=now(),
               tags=EXCLUDED.tags,
               notes_raw=EXCLUDED.notes_raw,
               collection_ids_zotero=EXCLUDED.collection_ids_zotero,
               meta_fresh=TRUE,
               item_type=COALESCE(library_items.item_type, EXCLUDED.item_type),
               extra_fields=${MERGE_EXTRA_SQL("EXCLUDED.extra_fields", "library_items.extra_fields")}`,
            [
              orcid, mapped.id, mapped.title, mapped.openalex_url, mapped.doi, mapped.year, mapped.venue,
              mapped.authors, mapped.abstract, mapped.pdf_url,
              mapped.zotero_key, mapped.zotero_version, mapped.tags, null, mapped.collection_ids_zotero,
              mapped.item_type, mapped.extra_fields ? JSON.stringify(mapped.extra_fields) : null
            ]
          );
          itemsSynced += 1;

          if (zoteroCollectionIds.length) {
            await pool.query(
              `DELETE FROM collection_items
               WHERE orcid=$1 AND paper_id=$2 AND collection_id = ANY($3::int[])`,
              [orcid, mapped.id, zoteroCollectionIds]
            );
          }
          for (const zk of mapped.collection_ids_zotero || []) {
            const cid = collectionMap.get(zk);
            if (!cid) continue;
            await pool.query(
              `INSERT INTO collection_items (orcid, collection_id, paper_id)
               VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
              [orcid, cid, mapped.id]
            );
          }

          if (sync_pdfs) {
            try {
              const childrenRes = await zoteroFetch(
                `${ZOTERO_BASE}/users/${zid}/items/${item.key}/children?itemType=attachment`,
                apiKey
              );
              const children = await childrenRes.json();
              const pdfChild = Array.isArray(children)
                ? children.find(c => (c?.data?.contentType === "application/pdf") || String(c?.data?.filename || "").toLowerCase().endsWith(".pdf"))
                : null;
              if (pdfChild?.key) {
                const fileRes = await zoteroFetch(`${ZOTERO_BASE}/users/${zid}/items/${pdfChild.key}/file`, apiKey);
                const buf = Buffer.from(await fileRes.arrayBuffer());
                // Zotero's /file endpoint can return an HTML error/login page instead
                // of the actual PDF (e.g. for linked-not-stored attachments). Storing
                // that silently would show a PDF badge that fails to open. Verify the
                // PDF magic bytes before uploading.
                if (buf.length < 5 || buf.toString("ascii", 0, 5) !== "%PDF-") {
                  throw new Error(`attachment ${pdfChild.key} is not a valid PDF (got ${buf.length} bytes)`);
                }
                const safeKey = String(item.key).replace(/[^\w.\-]/g, "_");
                const safeAttach = String(pdfChild.key).replace(/[^\w.\-]/g, "_");
                const fname = `zotero_${safeKey}_${safeAttach}.pdf`;
                const r2ZotKey = `pdfs/${orcid}/${fname}`;
                await uploadToR2(r2ZotKey, buf, "application/pdf");
                const urlPath = `r2:${r2ZotKey}`;
                await pool.query(
                  `INSERT INTO library_pdfs (orcid, paper_id, filename, storage_path, file_size, mime_type, source)
                   VALUES ($1,$2,$3,$4,$5,$6,$7)
                   ON CONFLICT (orcid, paper_id) DO UPDATE SET
                     filename=EXCLUDED.filename,
                     storage_path=EXCLUDED.storage_path,
                     file_size=EXCLUDED.file_size,
                     mime_type=EXCLUDED.mime_type,
                     source=EXCLUDED.source`,
                  [orcid, mapped.id, fname, urlPath, buf.length, "application/pdf", "zotero"]
                );
                await pool.query(
                  `UPDATE library_items SET local_pdf_path=$1 WHERE orcid=$2 AND id=$3`,
                  [urlPath, orcid, mapped.id]
                );
              }
            } catch (e) {
              errors.push(`PDF ${item.key}: ${e.message}`);
            }
          }
        } catch (e) {
          errors.push(`Item ${item.key}: ${e.message}`);
        }
      }
    }

    try {
      const delRes = await zoteroFetch(`${ZOTERO_BASE}/users/${zid}/deleted?since=${Number(lastVersion || 0)}`, apiKey);
      const del = await delRes.json();
      const deletedKeys = Array.isArray(del?.items) ? del.items : [];
      if (deletedKeys.length) {
        await pool.query(
          `UPDATE library_items SET deleted_at = now()
           WHERE orcid=$1 AND zotero_key = ANY($2::text[])`,
          [orcid, deletedKeys]
        );
      }
    } catch (e) {
      errors.push(`Deleted items: ${e.message}`);
    }

    await pool.query(
      `UPDATE zotero_connections SET last_sync_version=$1, last_synced_at=now()
       WHERE orcid=$2`,
      [newVersion, orcid]
    );
  } catch (e) {
    errors.push(e.message);
  } finally {
    const finishedAt = new Date();
    await pool.query(
      `INSERT INTO zotero_sync_log (orcid, started_at, finished_at, items_synced, errors)
       VALUES ($1,$2,$3,$4,$5)`,
      [orcid, startedAt, finishedAt, itemsSynced, JSON.stringify(errors)]
    );
  }

  return { synced: itemsSynced, errors };
}

/* ---------------------------
   Health + static
----------------------------*/
app.get("/health", (_req, res) => res.type("text").send("ok"));

// ── Public API rate limiting — protects external proxy endpoints from bot abuse ─
// These run before route handlers so limits apply to all matching paths.
// /api/paper/oa is the per-card PDF lookup (one per reference on a paper
// page, queued 3 at a time client-side, cached server-side) — it gets its
// own, larger bucket so a long reference list can't lock a visitor out of
// the other paper endpoints.
const _paperOaLimiter = rateLimiter(60_000, 240);
const _paperLimiter = rateLimiter(60_000, 60);           // 60 req/min per IP
app.use("/api/paper/", (req, res, next) =>
  (req.path === "/oa" ? _paperOaLimiter : _paperLimiter)(req, res, next));
app.use("/api/cite",        rateLimiter(60_000, 60));
app.use("/api/references/", rateLimiter(60_000, 40));  // reference checker: 10 refs per request
app.use("/api/profile/",    rateLimiter(60_000, 60));
app.use("/api/topic/",      rateLimiter(60_000, 20));
// journal-finder.html's default curated view alone renders 40+ journal
// cards, each firing an independent /api/journal/csl existence check (and
// now /api/journal/scimago on compare) on load — 20/min meant roughly half
// of them got silently 429'd on a first page load, with no visible error,
// just a download button/compare stat that should have appeared and
// didn't. Same failure shape already hit /api/field-data/ below; both
// endpoint families do cheap, cached lookups (a Map/DB read after the
// first request), so raising the ceiling is the right fix, not throttling
// the frontend to fire fewer of these.
app.use("/api/journal/",    rateLimiter(60_000, 120));
// 20 distinct field-data sources now exist (GBIF/iNat/WoC/CoL/WoRMS/OBIS/
// IUCN/eBird/Xeno-canto/ChEMBL/PDB/exoplanet/PANGAEA/materials/UniProt/
// Wikidata/World Bank/GeoNames/earthquakes/resolve-species), and a single
// species topic page load fires most of them at once — 30 req/min meant a
// normal user could trip our OWN rate limit just by loading one page twice
// (live-tested: reported live as spurious 429s on a real page load).
app.use("/api/field-data/", rateLimiter(60_000, 120));
// Outside-tool data on paper/topic pages (server/integrations.js) — a page
// fires 2-5 of these; each answer is cached server-side.
app.use("/api/integrations/", rateLimiter(60_000, 120));

// search.js/paper.js/topic.js now call OpenAlex through our own /api/openalex
// proxy (added so the OPENALEX_API_KEY can be attached server-side instead of
// shipping it to the browser) instead of api.openalex.org directly. A single
// search page can legitimately fire several calls (general + title-boost +
// author search), so this is deliberately generous — it exists to stop this
// endpoint being used as an open, keyed proxy to OpenAlex by someone other
// than our own frontend, not to throttle normal browsing.
app.use("/api/openalex/",   rateLimiter(60_000, 240));

// ── Write-surface rate limiting — these are auth-gated already, but a
// compromised/buggy client (or XSS in a logged-in tab) shouldn't be able to
// hammer the DB unbounded. Limits are generous enough for legitimate bulk
// use (importing/syncing many papers) while still capping runaway abuse.
app.use("/api/library",     rateLimiter(60_000, 120));
app.use("/api/collections", rateLimiter(60_000, 120));
app.use("/api/screening",   rateLimiter(60_000, 300)); // one request per keyboard decision
app.use("/mcp",             rateLimiter(60_000, 60)); // per-IP; a single agent session making several tool calls per turn is normal

// ── OpenAlex proxy ──────────────────────────────────────────────────────────
// search.js/paper.js/topic.js call this instead of api.openalex.org directly,
// so OPENALEX_API_KEY (raises the anonymous rate-limit ceiling) can be
// attached server-side and never shipped to the browser — an API key visible
// in client JS would be trivially copyable and tied to this account, unlike
// the public `mailto` param already in use everywhere. Upstream status code,
// body, and Retry-After header are passed through unchanged so the existing
// client-side retry/backoff logic (which reads res.status and Retry-After)
// keeps working without needing to know a proxy is involved. Short-TTL cache
// on successful responses also means concurrent visitors hitting the same
// query (e.g. two people loading the same popular paper) share one upstream
// call instead of each spending their own slice of the rate limit.
// Bounded: one "cited by" page is ~0.5 MB of text and a paper page asks for
// several; unbounded, a crawler rendering paper pages filled the heap.
const OPENALEX_PROXY_CACHE = new BoundedCache({ name: "openalex-proxy", maxEntries: 400, maxBytes: 24 * 1024 * 1024, maxItemBytes: 1.5 * 1024 * 1024 });
// OpenAlex bills list/search calls against the key's daily budget ($1 =
// ~10,000 list calls); single-record lookups are free. On 2026-12-18 the
// budget was gone by morning and every paper page lost its lists: Google
// and other crawlers render paper pages with JavaScript, and each render
// fires dozens of list calls through here. Crawlers now get single records
// and anything already cached, but no new list/search calls — the paper
// HTML they index is rendered server-side anyway.
const OPENALEX_PROXY_TTL_MS = 30 * 60 * 1000;
const isOpenAlexSingleton = (path) => /^(works|authors|sources|institutions|publishers|funders|topics|concepts|keywords)\/[^/]+$/i.test(path);

// filter=ids.openalex:W1|W2… (or openalex:…) and nothing else → ["W1", …]
function openAlexIdListFilter(filter) {
  const m = /^(?:ids\.)?openalex:([^,]+)$/i.exec(String(filter || ""));
  if (!m) return null;
  const ids = m[1].split("|").map((x) => x.trim().split("/").pop()).filter((x) => /^W\d+$/i.test(x));
  return ids.length && ids.length <= 200 ? ids : null;
}
async function openAlexSingles(ids, select) {
  const found = new Map();
  const queue = [...ids];
  const extra = (select ? `&select=${encodeURIComponent(select)}` : "") + `&mailto=${encodeURIComponent(OPENALEX_MAILTO)}` + (OPENALEX_API_KEY ? `&api_key=${encodeURIComponent(OPENALEX_API_KEY)}` : "");
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (queue.length) {
      const id = queue.shift();
      try {
        const r = await fetchWithTimeout(`${OPENALEX}/works/${id}?${extra.slice(1)}`, { headers: { Accept: "application/json" } }, OPENALEX_TIMEOUT_MS);
        if (r.ok) found.set(id, await r.json());
      } catch (_) { /* skip this one */ }
    }
  }));
  return ids.map((id) => found.get(id)).filter(Boolean);
}

// The same OpenAlex answer is fine for every visitor, so Cloudflare (our zone,
// cache rule on /api/openalex/*) may keep it 6 h: repeat views then cost
// neither Render bandwidth nor OpenAlex budget. Browsers keep it 5 min.
// Refusals (403 for crawler lists, 429, 5xx) are never stored.
const OPENALEX_EDGE_CACHE = "public, max-age=300, s-maxage=21600";
app.get(/^\/api\/openalex\/(.*)$/, async (req, res) => {
  const upstreamPath = req.params[0];
  const crawler = visitorKind(req.get("user-agent")).kind !== "people";
  const qs = new URLSearchParams(req.query);
  if (!qs.has("mailto")) qs.set("mailto", OPENALEX_MAILTO);
  const usingApiKey = OPENALEX_API_KEY && !qs.has("api_key");
  if (usingApiKey) qs.set("api_key", OPENALEX_API_KEY);
  const upstreamUrl = `${OPENALEX}/${upstreamPath}?${qs.toString()}`;

  const cacheKey = `${upstreamPath}?${req.query ? new URLSearchParams(req.query).toString() : ""}`;
  const cached = OPENALEX_PROXY_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    if (cached.retryAfter) res.setHeader("Retry-After", cached.retryAfter);
    res.setHeader("Cache-Control", cached.status === 200 ? OPENALEX_EDGE_CACHE : "no-store");
    return res.status(cached.status).type(cached.contentType).send(cached.body);
  }
  if (crawler && !isOpenAlexSingleton(upstreamPath)) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(403).json({ error: "Lists from OpenAlex are only loaded for people, not crawlers." });
  }

  try {
    let upstream = await fetchWithTimeout(upstreamUrl, { headers: { Accept: "application/json" } }, OPENALEX_TIMEOUT_MS);
    // The paid api_key can fail on its own budget/credits being exhausted
    // (a real, observed failure mode — a burst of calls, ours or a real
    // visitor's, can burn through a limited daily allowance well before
    // OpenAlex's own free anonymous-tier limit would ever kick in). That's
    // strictly worse than not sending a key at all, so on a 429 with a key
    // attached, retry once against the free mailto-only pool instead of
    // surfacing a hard failure the client can't do anything useful with.
    if (usingApiKey && upstream.status === 429) {
      const fallbackQs = new URLSearchParams(req.query);
      if (!fallbackQs.has("mailto")) fallbackQs.set("mailto", OPENALEX_MAILTO);
      const fallbackUrl = `${OPENALEX}/${upstreamPath}?${fallbackQs.toString()}`;
      upstream = await fetchWithTimeout(fallbackUrl, { headers: { Accept: "application/json" } }, OPENALEX_TIMEOUT_MS);
    }
    let body = await upstream.text();
    let contentType = upstream.headers.get("content-type") || "application/json";
    let retryAfter = upstream.headers.get("retry-after");
    let status = upstream.status;

    // Budget and free pool both refused, and the call only asks for given
    // works by id (reference lists, related works): single records are free,
    // so build the same page from them. Lists by search/filter can't be.
    const ids = status === 429 && upstreamPath === "works" ? openAlexIdListFilter(req.query?.filter) : null;
    if (ids) {
      const works = await openAlexSingles(ids, req.query?.select);
      if (works.length) {
        body = JSON.stringify({ meta: { count: works.length, page: 1, per_page: works.length, built_from_single_records: true }, results: works });
        contentType = "application/json"; retryAfter = null; status = 200;
      }
    }

    if (status === 200) {
      OPENALEX_PROXY_CACHE.set(cacheKey, {
        status, contentType, body, retryAfter,
        expiresAt: Date.now() + OPENALEX_PROXY_TTL_MS,
      });
    } else if (status === 429) {
      // Budget and free pool both out: remember the refusal for 5 min so
      // every page view doesn't ask OpenAlex (twice) again.
      OPENALEX_PROXY_CACHE.set(cacheKey, { status, contentType, body, retryAfter: retryAfter || "300", expiresAt: Date.now() + 5 * 60 * 1000 });
    }
    if (retryAfter) res.setHeader("Retry-After", retryAfter);
    res.setHeader("Cache-Control", status === 200 ? OPENALEX_EDGE_CACHE : "no-store");
    res.status(status).type(contentType).send(body);
  } catch (e) {
    res.status(502).json({ error: "OpenAlex upstream request failed" });
  }
});

// Purge stale proxy-cache entries every 10 min so it can't grow unbounded.
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of OPENALEX_PROXY_CACHE.entries()) {
    if (v.expiresAt <= now) OPENALEX_PROXY_CACHE.delete(k);
  }
}, 10 * 60 * 1000);

app.use(paperRoutes);
app.use(citeRoutes);
app.use(refcheckRoutes);
app.use(integrationRoutes);

app.get("/api/journal/integrity/clear-cache", async (req, res) => {
  if (!(await requireAdmin(req, res))) return;
  clearJournalIntegrityCache();
  res.json({ ok: true, message: "Cache cleared" });
});

app.get("/api/journal/integrity", async (req, res) => {
  const issn = (req.query.issn || "").trim();
  const issnL = (req.query.issnl || "").trim();
  const journalName = (req.query.name || "").trim();
  const sourceId = (req.query.id || "").trim();
  const homepageUrl = (req.query.url || "").trim();

  if (!issn && !issnL && !journalName && !sourceId && !homepageUrl) {
    return res.status(400).json({ error: "issn, issnl, name, id, or url required" });
  }

  try {
    const result = await checkJournalIntegrity({
      issn,
      issnL,
      journalName,
      openAlexSourceId: sourceId,
      homepageUrl
    });
    res.set("Cache-Control", "public, max-age=86400");
    res.json(result);
  } catch (err) {
    console.error("GET /api/journal/integrity failed:", err);
    res.status(500).json({ error: String(err?.message || err) });
  }
});

const staticRoot = path.resolve(__dirname, STATIC_DIR);
const uploadDir = path.join(staticRoot, "uploads", "materials");
const pdfUploadDir = path.join(staticRoot, "uploads", "pdfs");

// ── Unified PDF storage: R2 when configured, local filesystem otherwise ──────
// Used by both "Attach PDF" (/api/library/pdf) and "Add PDF" import
// (/api/library/import-pdf) so a saved PDF is always retrievable by
// sendLibraryPdf() regardless of which backend is active.
async function storePdfFile(orcid, paperId, buffer, contentType) {
  const safePaper = String(paperId).replace(/[^\w.\-]/g, "_");
  const fname = `${safePaper}_${Date.now()}.pdf`;

  if (r2Client) {
    const r2Key = `pdfs/${orcid}/${fname}`;
    await uploadToR2(r2Key, buffer, contentType || "application/pdf");
    return { storagePath: `r2:${r2Key}`, filename: fname };
  }

  await fsp.mkdir(path.join(pdfUploadDir, orcid), { recursive: true });
  const fullPath = path.join(pdfUploadDir, orcid, fname);
  await fsp.writeFile(fullPath, buffer);
  const safePath = ensureSafePath(pdfUploadDir, fullPath);
  return { storagePath: safePath, filename: fname, urlPath: `/uploads/pdfs/${orcid}/${fname}` };
}

// ── File attachments storage ─────────────────────────────────────────────────
// R2 in production. Local fallback lives OUTSIDE anything express.static
// serves (a dot-directory, which express.static ignores, plus a path outside
// staticRoot's uploads/), so a stored file is only ever reachable through
// the signed-in download endpoint below — never as a public URL.
const ATTACHMENT_MAX_BYTES = 50 * 1024 * 1024;
const attachmentDir = path.join(__dirname, "..", ".data", "attachments");
// Executables have no place in a research library and would make storage
// attractive for malware hosting; everything else is allowed, as in Zotero.
const BLOCKED_ATTACHMENT_EXT = /\.(exe|msi|bat|cmd|com|scr|pif|ps1|vbs|vbe|jse?|wsf|jar|app|dmg|pkg|apk|sh|dll)$/i;

function safeAttachmentName(name) {
  const base = String(name || "file").split(/[\\/]/).pop().trim() || "file";
  return base.replace(/[^\w.\- ()]/g, "_").slice(0, 150);
}

async function storeAttachmentFile(orcid, filename, buffer, contentType) {
  const key = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}_${safeAttachmentName(filename)}`;
  if (r2Client) {
    const r2Key = `attachments/${orcid}/${key}`;
    await uploadToR2(r2Key, buffer, contentType || "application/octet-stream");
    return `r2:${r2Key}`;
  }
  const dir = path.join(attachmentDir, orcid.replace(/[^\w\-]/g, "_"));
  await fsp.mkdir(dir, { recursive: true });
  const fullPath = path.join(dir, key);
  await fsp.writeFile(fullPath, buffer);
  return ensureSafePath(attachmentDir, fullPath);
}

async function deleteAttachmentFile(storagePath) {
  if (!storagePath) return;
  if (storagePath.startsWith("r2:")) return deleteFromR2(storagePath.slice(3));
  await fsp.unlink(storagePath).catch(e => { if (e.code !== "ENOENT") throw e; });
}

// Removes an item's attachments, files included (used when the item itself
// is deleted — otherwise the stored files would outlive it forever).
async function deleteItemAttachments(orcid, paperId) {
  const { rows } = paperId == null
    ? await pool.query(`DELETE FROM library_attachments WHERE orcid=$1 RETURNING storage_path`, [orcid])
    : await pool.query(`DELETE FROM library_attachments WHERE orcid=$1 AND paper_id=$2 RETURNING storage_path`, [orcid, paperId]);
  for (const r of rows) await deleteAttachmentFile(r.storage_path).catch(e => console.warn("attachment cleanup:", e?.message || e));
}

// Full-text extraction — fire-and-forget, called right after a PDF is
// stored (both upload paths below). Never awaited by the request handler:
// parsing a large PDF can take a couple seconds and the upload response
// shouldn't wait on it. Scanned-image PDFs with no real text layer are
// expected to yield empty/near-empty text, not an error — that's a
// legitimate outcome, not a failure, so it's logged at most, never
// surfaced to the user.
async function extractAndStorePdfText(orcid, paperId, buffer, precomputedText) {
  try {
    let text = precomputedText;
    if (text == null) {
      const parser = new PDFParse({ data: buffer });
      const result = await parser.getText();
      text = result?.text || "";
    }
    text = text.slice(0, 2_000_000); // guard against pathological outliers
    await pool.query(
      `UPDATE library_pdfs SET full_text=$1 WHERE orcid=$2 AND paper_id=$3`,
      [text, orcid, paperId]
    );
  } catch (e) {
    console.warn(`PDF text extraction failed for ${orcid}/${paperId}:`, e?.message || e);
  }
}

// Real decompressed page text + embedded Info dict, used to identify a
// "cold" PDF (DOI/title not in the raw uncompressed bytes, e.g. most
// modern FlateDecode-compressed publisher PDFs). Returns nulls on parse
// failure (e.g. scanned-image PDFs) rather than throwing — the caller
// already has a raw-byte fallback for that case.
async function extractPdfSignals(buffer) {
  try {
    // Sequential on purpose: running getText() and getInfo() in parallel on
    // one parser throws "DataCloneError: Cannot transfer object of
    // unsupported type" (pdfjs-dist 5.x) for EVERY PDF — confirmed live. It
    // was caught below and silently returned no text, so imported PDFs were
    // never identified from their page text and stored empty full-text.
    const parser = new PDFParse({ data: buffer });
    const textResult = await parser.getText();
    const info = await parser.getInfo();
    return {
      text: textResult?.text || "",
      title: info?.info?.Title?.trim() || null,
      author: info?.info?.Author?.trim() || null,
    };
  } catch (e) {
    console.warn("PDF signal extraction failed:", e?.message || e);
    return { text: "", title: null, author: null };
  }
}

// ── Identify which paper a PDF is (Zotero's "Retrieve Metadata for PDF") ────
// 1. DOI from the page text — the paper's OWN DOI, not the first one seen:
//    publishers repeat it in running headers/footers, while each cited
//    paper's DOI in the reference list appears once, so the most frequent DOI
//    on the first pages wins (ties go to the earliest).
// 2. arXiv ID.
// 3. No identifier: search OpenAlex by title — the PDF's embedded title,
//    then line runs from the top of page 1 — and accept a result ONLY when
//    its title is a near-exact match. A wrong paper's details attached
//    silently would be worse than just the filename.
const PDF_DOI_RE = /\b(10\.\d{4,9}\/[^\s"<>\][()|\\]+)/g;
const cleanPdfDoi = (s) => normalizeDoi(String(s).replace(/[.,;:)>\]]+$/, "")).toLowerCase();

// Letters of every script count (not just a–z): stripping non-Latin text
// once let a Japanese article titled "…(Japanese)…: Bitcoin: A Peer-to-Peer
// Electronic Cash System" pass as the Bitcoin paper itself — caught in testing.
function titleTokens(s) {
  return String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(t => t.length > 1);
}
function titleSimilarity(a, b) {
  const ta = titleTokens(a), tb = titleTokens(b);
  const A = new Set(ta), B = new Set(tb);
  if (A.size < 4 || B.size < 4) return 0;
  const la = ta.join(" ").length, lb = tb.join(" ").length;
  if (Math.min(la, lb) / Math.max(la, lb) < 0.85) return 0; // one title just contains the other
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}
const titlesMatch = (a, b) => titleSimilarity(a, b) >= 0.9;
function pdfTitleCandidates(infoTitle, text) {
  const out = [];
  const t = String(infoTitle || "").replace(/^﻿/, "").trim();
  if (t.length >= 15 && t.length <= 400 && !/^(microsoft (word|powerpoint)|untitled|document\d*\b|slide \d|presentation\b)|\.(docx?|pdf|tex|indd|rtf)$/i.test(t)) out.push(t);
  const lines = String(text || "").slice(0, 3000).split(/\n+/).map(l => l.trim()).filter(Boolean).slice(0, 40);
  for (let i = 0; i < lines.length; i++) {
    for (const n of [2, 1, 3]) {
      const c = lines.slice(i, i + n).join(" ").replace(/\s+/g, " ");
      const words = c.split(" ").length;
      if (words >= 5 && words <= 40 && c.length <= 300 && !/\b(doi|https?|copyright|license|received|accepted|©)\b/i.test(c)) out.push(c);
    }
  }
  return [...new Set(out)];
}
async function findOpenAlexWorkByTitle(candidates, maxQueries = 8) {
  let queries = 0;
  for (const cand of candidates) {
    if (queries >= maxQueries) break;
    const q = cand.normalize("NFKC").replace(/[^\p{L}\p{N}\s-]/gu, " ").replace(/\s+/g, " ").trim();
    if (q.split(" ").length < 4) continue;
    queries++;
    try {
      const qs = new URLSearchParams({ filter: `title.search:${q}`, per_page: "5", mailto: OPENALEX_MAILTO });
      if (OPENALEX_API_KEY) qs.set("api_key", OPENALEX_API_KEY);
      const data = await fetchJSONTimeout(`${OPENALEX}/works?${qs.toString()}`, {}, 8000);
      let best = null, bestScore = 0;
      for (const w of data.results || []) {
        const score = titleSimilarity(w.display_name || w.title, cand);
        if (score > bestScore) { best = w; bestScore = score; }
      }
      if (best && bestScore >= 0.9) return best;
    } catch (_) { /* try the next candidate */ }
  }
  return null;
}

// fallbackText: already-known text for this PDF (e.g. OCR output for a
// scanned PDF, which has no text layer of its own to extract).
async function identifyPdf(buffer, fallbackText) {
  const signals = await extractPdfSignals(buffer);
  const text = (signals.text || "").trim() ? signals.text : String(fallbackText || "");
  let doi = "";
  if (text.trim()) {
    // Only DOIs that occur before the reference list count — otherwise a
    // paper that doesn't print its own DOI would be filed as the first paper
    // it cites. Most frequent wins (own DOI repeats in headers/footers).
    const refHeading = /(^|\n)\s*(references|literature cited|bibliography|works cited|reference list)\b/i.exec(text);
    const refStart = refHeading ? refHeading.index : Infinity;
    const counts = new Map();
    for (const m of text.slice(0, 60000).matchAll(PDF_DOI_RE)) {
      if (m.index >= refStart) break;
      const d = cleanPdfDoi(m[1]);
      if (d) counts.set(d, (counts.get(d) || 0) + 1);
    }
    doi = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
  } else {
    // No text layer (scanned) or extraction failed: fall back to the
    // uncompressed bytes, where XMP metadata (prism:doi etc.) can sit.
    const raw = buffer.slice(0, 65536).toString("latin1") + "\n" + buffer.slice(Math.max(0, buffer.length - 32768)).toString("latin1");
    const m = raw.match(PDF_DOI_RE);
    doi = m ? cleanPdfDoi(m[0]) : "";
  }
  let arxivId = "";
  if (!doi) {
    const am = text.slice(0, 20000).match(/arxiv[:\s\/]*(\d{4}\.\d{4,5}(?:v\d+)?)/i);
    if (am) arxivId = am[1];
  }
  let work = null;
  let matchedBy = null;
  const tryGet = async (path) => { try { return await fetchJSONTimeout(`${OPENALEX}/works/${path}`, {}, 10000); } catch (_) { return null; } };
  // A looked-up paper must actually be THIS PDF: its title has to appear near
  // the start of the text. Guards against picking up some other DOI that
  // happens to be printed early (a cited paper, a dataset, a related article).
  const head = titleTokens(text.slice(0, 6000));
  const titleOnFirstPages = (w) => {
    if (!text.trim()) return true; // no text to check against (raw-bytes DOI)
    const t = titleTokens(w?.display_name || w?.title);
    if (t.length < 3) return true;
    const hs = new Set(head);
    return t.filter(x => hs.has(x)).length / t.length >= 0.8;
  };
  if (doi) {
    work = await tryGet(`doi:${encodeURIComponent(doi)}`);
    if (work && !titleOnFirstPages(work)) { work = null; doi = ""; }
    if (work) matchedBy = "doi";
  }
  if (!work && arxivId) {
    work = await tryGet(`arxiv:${encodeURIComponent(arxivId)}`);
    if (work && !titleOnFirstPages(work)) work = null;
    if (work) matchedBy = "arxiv";
  }
  if (!work && !doi) {
    work = await findOpenAlexWorkByTitle(pdfTitleCandidates(signals.title, text));
    if (work) matchedBy = "title";
  }
  return { doi: doi || null, arxivId: arxivId || null, work, matchedBy, text, infoTitle: signals.title };
}

async function readStoredPdf(storagePath) {
  if (String(storagePath).startsWith("r2:")) {
    if (!r2Client) throw new Error("File storage unavailable");
    const obj = await r2Client.send(new GetObjectCommand({ Bucket: R2_BUCKET, Key: storagePath.slice(3) }));
    return Buffer.from(await obj.Body.transformToByteArray());
  }
  return fsp.readFile(ensureSafePath(pdfUploadDir, storagePath));
}

// Item fields from an OpenAlex work (what both PDF import and "Retrieve
// metadata" write).
function libraryFieldsFromWork(work, fallbackDoi) {
  return {
    title: work.display_name || work.title || null,
    openalex_id: normalizeOpenAlexId(work.id || ""),
    openalex_url: work.id || null,
    doi: work.doi ? normalizeDoi(work.doi) : (fallbackDoi || null),
    year: work.publication_year ?? null,
    venue: work?.primary_location?.source?.display_name || null,
    authors: (work.authorships || []).map(a => a?.author?.display_name).filter(Boolean).join(", ") || null,
    cited_by: work.cited_by_count ?? 0,
    abstract: work.abstract_inverted_index ? invertAbstract(work.abstract_inverted_index) : null,
    item_type: oaItemType(work),
    extra_fields: oaExtraFields(work, oaItemType(work)),
  };
}

// OCR engine for scanned PDFs (Tesseract.js) — served straight from
// node_modules rather than committed to the repo (~6MB of wasm + language
// data) or loaded from a third-party CDN. Runs entirely in the reader's
// browser (Render's free tier can't absorb OCR CPU/memory load server-
// side). Package-versioned, so safe to cache for a week.
const OCR_STATIC_OPTS = { maxAge: NODE_ENV === "production" ? "7d" : 0 };
app.use("/ocr/js",   express.static(path.join(__dirname, "..", "node_modules", "tesseract.js", "dist"), OCR_STATIC_OPTS));
app.use("/ocr/core", express.static(path.join(__dirname, "..", "node_modules", "tesseract.js-core"), OCR_STATIC_OPTS));
app.use("/ocr/lang", express.static(path.join(__dirname, "..", "node_modules", "@tesseract.js-data", "eng", "4.0.0_best_int"), OCR_STATIC_OPTS));

// ── Paper pages readable without JavaScript (Google, Bing, AI search) ───────
// paper.html is filled in by scripts/paper.js in the browser, so a crawler
// that doesn't run JavaScript (most AI crawlers; Google often defers it) saw
// the same "Research Paper | ScienceEcosystem" title and "Loading paper…"
// text on every paper. This route looks the work up on OpenAlex (cached,
// short timeout) and writes its title, description, canonical URL, Google
// Scholar citation_* tags (also read by Zotero's connector), schema.org
// JSON-LD and a plain header + abstract into the page before sending it.
// paper.js still renders the full page and replaces those blocks as before.
// If OpenAlex is slow or down, the untouched template goes out — never a
// broken page.
const SITE_ORIGIN = "https://scienceecosystem.org";
const PAPER_META_CACHE = new BoundedCache({ name: "paper-meta", maxEntries: 3000, maxBytes: 12 * 1024 * 1024 });
const PAPER_META_TTL_MS = 24 * 60 * 60 * 1000;
const PAPER_META_MAX = 5000;
const PAPER_META_TIMEOUT_MS = 2500;
const PAPER_META_FIELDS = "id,doi,display_name,publication_year,publication_date,authorships,primary_location,biblio,abstract_inverted_index,type,language";

function paperIdForOpenAlex(raw) {
  let s = String(raw || "").trim();
  if (!s) return "";
  if (s.includes("openalex.org/")) s = s.split("/").filter(Boolean).pop();
  const doi = s.match(/10\.\d{4,9}\/\S+/i);
  if (doi) return "doi:" + doi[0].replace(/[">)\]]+$/g, "");
  return /^W\d+$/i.test(s) ? s.toUpperCase() : "";
}

async function getWorkForMeta(id) {
  const hit = PAPER_META_CACHE.get(id);
  if (hit && hit.expiresAt > Date.now()) return hit.value;
  const qs = new URLSearchParams({ select: PAPER_META_FIELDS, mailto: OPENALEX_MAILTO });
  if (OPENALEX_API_KEY) qs.set("api_key", OPENALEX_API_KEY);
  const r = await fetchWithTimeout(`${OPENALEX}/works/${encodeURIComponent(id)}?${qs}`,
    { headers: { Accept: "application/json" } }, PAPER_META_TIMEOUT_MS);
  let value;
  if (r.status === 404) value = { notFound: true };
  else if (!r.ok) throw new Error("OpenAlex " + r.status);
  else value = { work: await r.json() };
  if (PAPER_META_CACHE.size >= PAPER_META_MAX) PAPER_META_CACHE.delete(PAPER_META_CACHE.keys().next().value);
  PAPER_META_CACHE.set(id, { value, expiresAt: Date.now() + PAPER_META_TTL_MS });
  return value;
}

function htmlEsc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function plainText(s) { return String(s || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(); }
function clip(s, n) { s = plainText(s); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s; }

function paperHeadAndBody(work) {
  const title = plainText(work.display_name) || "Untitled";
  const doi = work.doi ? String(work.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i, "") : "";
  const idTail = String(work.id || "").split("/").pop();
  const canonical = `${SITE_ORIGIN}/paper.html?id=${encodeURIComponent(doi ? "doi:" + doi : idTail)}`;
  const authors = (work.authorships || []).map(a => a?.author?.display_name).filter(Boolean);
  const venue = work.primary_location?.source?.display_name || "";
  const year = work.publication_year || "";
  const abstract = work.abstract_inverted_index ? plainText(invertAbstract(work.abstract_inverted_index)) : "";
  const byline = [authors.length > 3 ? authors.slice(0, 3).join(", ") + " et al." : authors.join(", "),
    venue, year].filter(Boolean).join(" · ");
  const description = abstract ? clip(abstract, 300) : clip(`${title}. ${byline}.`, 300);
  const b = work.biblio || {};

  const meta = [
    `<title>${htmlEsc(clip(title, 150))} | ScienceEcosystem</title>`,
    `<meta name="description" content="${htmlEsc(description)}" />`,
    `<link rel="canonical" href="${htmlEsc(canonical)}" />`,
    `<meta property="og:type" content="article" />`,
    `<meta property="og:site_name" content="ScienceEcosystem" />`,
    `<meta property="og:title" content="${htmlEsc(title)}" />`,
    `<meta property="og:description" content="${htmlEsc(description)}" />`,
    `<meta property="og:url" content="${htmlEsc(canonical)}" />`,
    `<meta name="twitter:card" content="summary" />`,
    `<meta name="citation_title" content="${htmlEsc(title)}" />`,
    ...authors.slice(0, 100).map(a => `<meta name="citation_author" content="${htmlEsc(a)}" />`),
    work.publication_date ? `<meta name="citation_publication_date" content="${htmlEsc(String(work.publication_date).replace(/-/g, "/"))}" />` : "",
    venue ? `<meta name="citation_journal_title" content="${htmlEsc(venue)}" />` : "",
    b.volume ? `<meta name="citation_volume" content="${htmlEsc(b.volume)}" />` : "",
    b.issue ? `<meta name="citation_issue" content="${htmlEsc(b.issue)}" />` : "",
    b.first_page ? `<meta name="citation_firstpage" content="${htmlEsc(b.first_page)}" />` : "",
    b.last_page ? `<meta name="citation_lastpage" content="${htmlEsc(b.last_page)}" />` : "",
    doi ? `<meta name="citation_doi" content="${htmlEsc(doi)}" />` : "",
  ].filter(Boolean);

  const ld = {
    "@context": "https://schema.org",
    "@type": "ScholarlyArticle",
    headline: clip(title, 110),
    name: title,
    url: canonical,
    author: authors.slice(0, 50).map(n => ({ "@type": "Person", name: n })),
  };
  if (work.publication_date) ld.datePublished = work.publication_date;
  if (venue) ld.isPartOf = { "@type": "Periodical", name: venue };
  if (abstract) ld.abstract = clip(abstract, 5000);
  if (doi) { ld.sameAs = "https://doi.org/" + doi; ld.identifier = { "@type": "PropertyValue", propertyID: "DOI", value: doi }; }
  if (work.language) ld.inLanguage = work.language;
  meta.push(`<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>`);

  const header = `<h1 class="paper-title">${htmlEsc(title)}</h1>`
    + (byline ? `<p class="muted">${htmlEsc(byline)}</p>` : "")
    + (doi ? `<p class="muted">DOI: <a href="https://doi.org/${htmlEsc(doi)}" rel="noopener">${htmlEsc(doi)}</a></p>` : "");
  const abstractHtml = abstract ? `<h2>Abstract</h2><p>${htmlEsc(abstract)}</p>` : "";
  return { meta: meta.join("\n  "), header, abstractHtml };
}

function fillPaperTemplate(tpl, parts, opts) {
  let html = tpl;
  if (parts) {
    html = html
      .replace(/<title>[\s\S]*?<\/title>\s*<meta name="description"[^>]*>/, parts.meta)
      .replace('<div id="paperHeaderMain">Loading paper…</div>', `<div id="paperHeaderMain">${parts.header}</div>`)
      .replace('<section class="paper-section" id="abstractBlock"></section>',
        `<section class="paper-section" id="abstractBlock">${parts.abstractHtml}</section>`);
  }
  if (opts && opts.noindex) html = html.replace("</head>", '<meta name="robots" content="noindex" />\n</head>');
  return html;
}

app.get(["/paper", "/paper.html"], async (req, res, next) => {
  let tpl;
  try { tpl = await fsp.readFile(path.join(staticRoot, "paper.html"), "utf8"); }
  catch (_) { return next(); }
  res.set("Cache-Control", "no-cache");
  res.type("html");
  const id = paperIdForOpenAlex(req.query.id);
  if (!id) return res.send(fillPaperTemplate(tpl, null, { noindex: true }));
  try {
    const got = await getWorkForMeta(id);
    if (got.notFound) return res.status(404).send(fillPaperTemplate(tpl, null, { noindex: true }));
    return res.send(fillPaperTemplate(tpl, paperHeadAndBody(got.work)));
  } catch (e) {
    return res.send(tpl); // OpenAlex slow/down: plain page, paper.js still renders it
  }
});

// staticRoot is the whole project folder, so only these paths are public:
// pages, assets/, scripts/, pdfjs/ and the few root files browsers need.
// Everything else (server/, routes/, migrations/, node_modules/, uploads/,
// business_plan/, *.md, package.json …) gets a 404. Add new public folders here.
const PUBLIC_STATIC = /^\/(?:$|[A-Za-z0-9_-]+(?:\.html)?$|(?:assets|scripts|pdfjs)\/|(?:style\.css|manifest\.json|service-worker\.js|robots\.txt|sitemap\.xml)$)/;
const serveStatic = express.static(staticRoot, {
  extensions: ["html"],
  setHeaders(res, filePath) {
    const ext = path.extname(filePath).toLowerCase();
    const base = path.basename(filePath);
    if (ext === ".html" || ext === ".json" || base === "service-worker.js") {
      // Always fetch fresh — these files change with every deploy
      res.set("Cache-Control", "no-cache");
    } else if (ext === ".js" || ext === ".css") {
      // Browsers still revalidate every time (max-age=0), but Cloudflare may
      // keep a copy for 10 minutes (s-maxage), so repeat requests for the
      // same script stop counting against Render's bandwidth. A deploy shows
      // up within 10 minutes, or at once after a Cloudflare cache purge.
      res.set("Cache-Control", NODE_ENV === "production" ? "public, max-age=0, s-maxage=600" : "no-cache");
    } else {
      // Images, fonts, icons — stable, cache for 7 days
      res.set("Cache-Control", NODE_ENV === "production" ? "public, max-age=604800" : "no-cache");
    }
  }
});
app.use((req, res, next) => (PUBLIC_STATIC.test(req.path) && !req.path.includes("..")) ? serveStatic(req, res, next) : next());

function isPathInside(baseDir, targetPath) {
  const rel = path.relative(baseDir, targetPath);
  return !!rel && !rel.startsWith("..") && !path.isAbsolute(rel);
}
function ensureSafePath(baseDir, targetPath) {
  const resolved = path.resolve(targetPath);
  const baseResolved = path.resolve(baseDir);
  if (!isPathInside(baseResolved, resolved)) {
    const err = new Error("Invalid file path");
    err.code = "INVALID_PATH";
    throw err;
  }
  return resolved;
}

/* ---------------------------
   ORCID OAuth
----------------------------*/
app.get("/auth/orcid/login", rateLimiter(15 * 60 * 1000, 20), (req, res) => {
  console.log("\n=== ORCID LOGIN INITIATED ===");
  console.log("Time:", new Date().toISOString());
  console.log("Environment check:");
  console.log("  ORCID_BASE:", process.env.ORCID_BASE);
  console.log("  ORCID_CLIENT_ID:", process.env.ORCID_CLIENT_ID);
  console.log("  ORCID_REDIRECT_URI:", process.env.ORCID_REDIRECT_URI);

  const state = crypto.randomBytes(16).toString("hex");
  res.cookie("orcid_oauth", JSON.stringify({ state }), {
    httpOnly: true,
    sameSite: "lax",
    secure: NODE_ENV === "production",
    path: "/"
  });

  const params = new URLSearchParams({
    client_id: ORCID_CLIENT_ID,
    response_type: "code",
    scope: ORCID_SCOPE,
    redirect_uri: ORCID_REDIRECT_URI,
    state
  });
  const authUrl = `${ORCID_BASE}/oauth/authorize?${params.toString()}`;
  console.log("Generated auth URL:", authUrl);
  console.log("Redirecting to ORCID...");
  console.log("===============================\n");
  return res.redirect(authUrl);
});

function sendAuthError(res, message) {
  res.status(400).type("html").send(`
    <!doctype html>
    <html><body style="font-family:Arial,sans-serif;padding:2rem;">
      <h2>Login error</h2>
      <p>${message}</p>
      <p><a href="/auth/orcid/login">Try logging in again</a> or go back to the <a href="/">home page</a>.</p>
    </body></html>
  `);
}

app.get("/auth/orcid/callback", async (req, res) => {
  console.log("\n=== ORCID CALLBACK RECEIVED ===");
  console.log("Time:", new Date().toISOString());
  console.log("Query params:", req.query);
  console.log("Full URL:", req.protocol + '://' + req.get('host') + req.originalUrl);

  const { code, state, error, error_description } = req.query;
  if (error) {
    console.error("❌ ORCID returned error:", error, error_description);
    console.log("===============================\n");
    return sendAuthError(res, `ORCID error: ${String(error_description || error)}`);
  }
  if (!code) {
    console.error("❌ No authorization code received");
    console.error("This usually means redirect URI mismatch");
    console.log("===============================\n");
    return res.redirect("/auth/orcid/login");
  }
  console.log("✓ Authorization code received:", String(code).substring(0, 20) + "...");
  console.log("Exchanging code for token...");
  const oauthCookie = req.cookies?.orcid_oauth;
  try {
    const parsed = JSON.parse(oauthCookie || "{}");
    if (parsed.state !== state) return sendAuthError(res, "State mismatch. Please try logging in again.");
  } catch (_e) {
    return sendAuthError(res, "Session expired. Please try logging in again.");
  }
  res.clearCookie("orcid_oauth", { path: "/" });

  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: ORCID_REDIRECT_URI
  });

  try {
    console.log("Sending token request to ORCID...");
    const tokenRes = await fetch(`${ORCID_BASE}/oauth/token`, {
      method: "POST",
      headers: {
        "Accept": "application/json",
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: (() => {
        const withClient = new URLSearchParams(form);
        withClient.set("client_id", ORCID_CLIENT_ID);
        withClient.set("client_secret", ORCID_CLIENT_SECRET);
        return withClient;
      })()
    });
    console.log("Token response status:", tokenRes.status);
    if (!tokenRes.ok) {
      const t = await tokenRes.text().catch(() => "");
      console.error("ORCID token exchange failed:", tokenRes.status, t, "redirect:", ORCID_REDIRECT_URI);
      return sendAuthError(res, `Token exchange failed: ${tokenRes.status} ${t || "No response body."}`);
    }

    const token = await tokenRes.json();
    console.log("Token data received:", {
      access_token: token.access_token ? "present" : "missing",
      orcid: token.orcid,
      expires_in: token.expires_in
    });
    const orcid = token.orcid;
    if (!orcid) return sendAuthError(res, "Token response missing ORCID iD");

    // Name comes directly from the ORCID token response (always present)
    let name = (token.name || "").trim() || null;
    let prefill = {};
    // Fetch public record for profile prefill (pub.orcid.org = public API, no auth needed).
    // Every field below is filled only if currently blank — see upsertUser()'s
    // COALESCE pattern — so re-logging-in never overwrites anything the
    // researcher has since edited by hand in settings.
    try {
      const recRes = await fetch(`https://pub.orcid.org/v3.0/${orcid}/record`, {
        headers: { "Accept": "application/json" }
      });
      if (recRes.ok) {
        const rec = await recRes.json();
        prefill = parseOrcidRecord(rec);
        if (!name) name = prefill.name;
      }
    } catch {}

    await upsertUser({
      orcid, name, affiliation: prefill.affiliation || null,
      affiliations: prefill.affiliations?.length ? prefill.affiliations : null,
      bio: prefill.bio || null,
      keywords: prefill.keywords?.length ? prefill.keywords : null,
      google_scholar_url: prefill.google_scholar_url || null,
      researchgate_url: prefill.researchgate_url || null,
      semantic_scholar_url: prefill.semantic_scholar_url || null,
      github_url: prefill.github_url || null,
      linkedin_url: prefill.linkedin_url || null,
      twitter_url: prefill.twitter_url || null,
      wos_url: prefill.wos_url || null,
      website_url: prefill.website_url || null,
    });
    await setSession(res, {
      orcid,
      orcid_access_token: token.access_token || null,
      orcid_scope: token.scope || null,
      orcid_expires_in: token.expires_in || null,
      orcid_token_type: token.token_type || null
    });
    console.log("✓ Token exchange successful");
    console.log("✓ User authenticated:", orcid);
    console.log("===============================\n");
    res.redirect("/user-profile.html");
  } catch (e) {
    console.error("❌ Token exchange failed:", e);
    console.log("===============================\n");
    return sendAuthError(res, `Login failed. Please try again. (${e.message || e})`);
  }
});

/* ---------------------------
   Upload helpers (materials)
----------------------------*/
// Parses multipart/form-data on raw bytes. Parts are delimited by
// CRLF + "--boundary" (RFC 7578); within a part only the FIRST blank line
// separates headers from the body. The old string-based parser split each
// part at every "\r\n\r\n" and kept the first two pieces, so any file
// containing a blank CRLF line (common in PDFs with CRLF line endings) was
// silently cut short there and stored truncated ("Invalid Root reference"
// in the reader). Headers and text fields are UTF-8 (non-ASCII filenames
// and titles used to be read as latin1).
function parseMultipartBuffer(buffer, boundaryStr) {
  const delim = Buffer.from(`--${boundaryStr}`);
  const nextDelim = Buffer.from(`\r\n--${boundaryStr}`);
  const fields = {};
  const files = [];
  let pos = buffer.indexOf(delim);
  while (pos !== -1) {
    let start = pos + delim.length;
    if (buffer[start] === 0x2d && buffer[start + 1] === 0x2d) break; // closing "--boundary--"
    if (buffer[start] === 0x0d && buffer[start + 1] === 0x0a) start += 2;
    const end = buffer.indexOf(nextDelim, start);
    if (end === -1) break;
    const part = buffer.subarray(start, end);
    pos = end + 2;

    const headerEnd = part.indexOf("\r\n\r\n");
    if (headerEnd === -1) continue;
    const headerLines = part.subarray(0, headerEnd).toString("utf8").split("\r\n").filter(Boolean);
    const body = part.subarray(headerEnd + 4);
    const dispoLine = headerLines.find(l => l.toLowerCase().startsWith("content-disposition"));
    if (!dispoLine) continue;
    const nameMatch = dispoLine.match(/\bname="([^"]*)"/i);
    const filenameMatch = dispoLine.match(/filename="([^"]*)"/i);

    if (filenameMatch && filenameMatch[1]) {
      const typeLine = headerLines.find(l => l.toLowerCase().startsWith("content-type"));
      const contentType = typeLine ? typeLine.split(":").slice(1).join(":").trim() : null;
      const buf = Buffer.from(body); // own copy, not a view on the whole request
      files.push({ field: nameMatch?.[1] || "file", filename: filenameMatch[1], buffer: buf, size: buf.length, contentType });
    } else if (nameMatch) {
      fields[nameMatch[1]] = body.toString("utf8").trim();
    }
  }
  return { fields, files };
}

async function parseMultipartForm(req, maxSize = 15 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const ctype = req.headers["content-type"] || "";
    const boundaryMatch = ctype.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
    if (!boundaryMatch) return reject(new Error("Missing multipart boundary"));
    const boundaryStr = (boundaryMatch[1] || boundaryMatch[2]).trim();
    const chunks = [];
    let total = 0;

    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxSize) {
        reject(new Error("Upload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("error", reject);
    req.on("end", () => {
      try { resolve(parseMultipartBuffer(Buffer.concat(chunks), boundaryStr)); }
      catch (e) { reject(e); }
    });
  });
}

async function saveUploadedFile(file) {
  if (!file?.buffer?.length) return null;
  await fsp.mkdir(uploadDir, { recursive: true });
  const safeBase = (file.filename || "file").replace(/[^\w.\-]/g, "_");
  const fname = `${Date.now()}_${crypto.randomBytes(5).toString("hex")}_${safeBase}`;
  const fullPath = path.join(uploadDir, fname);
  await fsp.writeFile(fullPath, file.buffer);
  return { name: file.filename || "file", url: `/uploads/materials/${fname}`, size: file.size || file.buffer.length };
}

/* ---------------------------
   Auth + existing Library API
----------------------------*/
app.post("/auth/logout", async (req, res) => {
  await clearSession(req, res);
  res.status(204).end();
});

app.get("/api/me", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  const row = await getUser(sess.orcid);
  if (!row) return res.status(404).json({ error: "User not found" });
  // Saved-search alerts: the nav badge reads the stored count (cheap), and
  // any search not checked for 12h is re-checked in the background — every
  // page loads /api/me, so alerts stay fresh without a scheduled job (which
  // Render's free tier, asleep when idle, couldn't run reliably anyway).
  let alerts_new = 0;
  try {
    const { rows } = await pool.query(`SELECT COALESCE(SUM(new_count),0)::int AS n FROM saved_searches WHERE orcid=$1`, [sess.orcid]);
    alerts_new = rows[0]?.n || 0;
    refreshStaleSavedSearches(sess.orcid).catch(() => {});
  } catch (_) {}
  let library_access = null;
  try {
    const { rows } = await pool.query(`SELECT library_proxy_prefix, library_name FROM users WHERE orcid=$1`, [sess.orcid]);
    if (rows[0]?.library_proxy_prefix) library_access = { prefix: rows[0].library_proxy_prefix, name: rows[0].library_name || null };
  } catch (_) {}
  res.json({ ...row, alerts_new, library_access });
});

/* ---------------------------
   Institutional library access (EZproxy / OpenAthens)
----------------------------*/
// Accepts what libraries actually publish: an EZproxy-style prefix ending
// in "url=" or "qurl=" (the article link is appended), any https link with
// a "{url}" placeholder, or just an institution domain, which becomes the
// OpenAthens redirector. https only — this string ends up as a link target.
function normalizeLibraryProxy(input) {
  let s = String(input || "").trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) {
    const domain = s.toLowerCase().replace(/^www\./, "");
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return { error: "Paste your library's proxy link (https://…url=) or your institution's web domain (e.g. uni.ac.nz)" };
    return { prefix: `https://go.openathens.net/redirector/${domain}?url=` };
  }
  let u;
  try { u = new URL(s.replace("{url}", "PLACEHOLDER")); } catch { return { error: "That doesn't look like a valid link" }; }
  if (u.protocol !== "https:") return { error: "The library link must start with https://" };
  if (s.includes("{url}")) return { prefix: s };
  // People often paste a full example link (…url=https://doi.org/…): keep
  // everything up to and including "url=".
  const m = s.match(/^(.*?[?&]q?url=)/i);
  if (!m) return { error: 'The link should end in "url=" (EZproxy) or contain {url} where the article link goes' };
  return { prefix: m[1] };
}

app.get("/api/settings/library-access", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const { rows } = await pool.query(`SELECT library_proxy_prefix, library_name FROM users WHERE orcid=$1`, [sess.orcid]);
  res.json({ prefix: rows[0]?.library_proxy_prefix || null, name: rows[0]?.library_name || null });
});

app.put("/api/settings/library-access", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const name = String(req.body?.name || "").trim().slice(0, 120) || null;
  const raw = String(req.body?.proxy || "").trim();
  if (!raw) {
    await pool.query(`UPDATE users SET library_proxy_prefix=NULL, library_name=NULL WHERE orcid=$1`, [sess.orcid]);
    return res.json({ prefix: null, name: null });
  }
  const parsed = normalizeLibraryProxy(raw);
  if (parsed?.error) return res.status(400).json({ error: parsed.error });
  await pool.query(`UPDATE users SET library_proxy_prefix=$2, library_name=$3 WHERE orcid=$1`, [sess.orcid, parsed.prefix, name]);
  res.json({ prefix: parsed.prefix, name });
});

/* ---------------------------
   Author-profile problem reports
----------------------------*/
// OpenAlex's author disambiguation sometimes attaches someone else's works
// to a profile or splits one person across several profiles. Signed-in
// users can report it; the profile's own owner (matched through their
// claimed/merged OpenAlex IDs) gets the fix applied immediately, everyone
// else's report waits for admin review. Approved fixes are a local overlay
// (author_profile_overrides) — OpenAlex itself has no correction API, so
// the admin view also generates ready-to-paste text for OpenAlex support.
const AUTHOR_REPORT_TYPES = new Set(["wrong_works", "duplicate", "other"]);
const authorTailOf = (s) => String(s || "").trim().replace(/^https?:\/\/openalex\.org\//i, "").toUpperCase();
const isAuthorTail = (s) => /^A\d{4,}$/.test(s);
const isWorkTail = (s) => /^W\d{4,}$/.test(s);

async function applyAuthorReport(report, appliedBy) {
  if (report.report_type === "wrong_works") {
    for (const w of report.work_ids || []) {
      await pool.query(
        `INSERT INTO author_profile_overrides (author_id, kind, value, report_id, created_by)
         VALUES ($1,'exclude_work',$2,$3,$4) ON CONFLICT DO NOTHING`,
        [report.author_id, w, report.id, appliedBy]
      );
    }
  } else if (report.report_type === "duplicate" && report.other_author_id) {
    // Merging is symmetric: whichever of the two profiles you open shows both.
    for (const [a, b] of [[report.author_id, report.other_author_id], [report.other_author_id, report.author_id]]) {
      await pool.query(
        `INSERT INTO author_profile_overrides (author_id, kind, value, report_id, created_by)
         VALUES ($1,'merge_author',$2,$3,$4) ON CONFLICT DO NOTHING`,
        [a, b, report.id, appliedBy]
      );
    }
  }
}

function openAlexCorrectionText(r) {
  const base = `https://openalex.org/${r.author_id}`;
  if (r.report_type === "wrong_works") {
    return `Author profile ${base} includes works that are not by this author:\n`
      + r.work_ids.map(w => `- https://openalex.org/${w}`).join("\n")
      + (r.note ? `\n\nDetails: ${r.note}` : "")
      + `\n\nPlease remove these works from this author profile.`;
  }
  if (r.report_type === "duplicate") {
    return `These two author profiles are the same person and should be merged:\n- ${base}\n- https://openalex.org/${r.other_author_id}`
      + (r.note ? `\n\nDetails: ${r.note}` : "");
  }
  return `Problem with author profile ${base}:\n${r.note || ""}`;
}

app.post("/api/author-reports", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const authorId = authorTailOf(req.body?.author_id);
  const type = String(req.body?.report_type || "");
  const note = String(req.body?.note || "").trim().slice(0, 2000) || null;
  if (!isAuthorTail(authorId) || !AUTHOR_REPORT_TYPES.has(type)) return res.status(400).json({ error: "author_id and a valid report_type are required" });
  const workIds = [...new Set((Array.isArray(req.body?.work_ids) ? req.body.work_ids : []).map(w => String(w || "").trim().replace(/^https?:\/\/openalex\.org\//i, "").toUpperCase()))].filter(isWorkTail).slice(0, 200);
  const otherId = type === "duplicate" ? authorTailOf(req.body?.other_author_id) : null;
  if (type === "wrong_works" && !workIds.length) return res.status(400).json({ error: "Select at least one work that isn't by this author" });
  if (type === "duplicate" && (!isAuthorTail(otherId) || otherId === authorId)) return res.status(400).json({ error: "Enter the other profile's OpenAlex author ID (A…) or link" });
  if (type === "other" && !note) return res.status(400).json({ error: "Describe the problem" });
  try {
    const { rows: pend } = await pool.query(`SELECT count(*)::int AS n FROM author_reports WHERE orcid=$1 AND status='pending'`, [sess.orcid]);
    if (pend[0].n >= 20) return res.status(429).json({ error: "You have 20 reports waiting for review — please wait for those first" });
    const isOwner = (await getUserAuthorIds(sess.orcid)).map(authorTailOf).includes(authorId);
    const autoApply = isOwner && type !== "other";
    const { rows } = await pool.query(
      `INSERT INTO author_reports (orcid, author_id, report_type, work_ids, other_author_id, note, status, auto_applied, reviewed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8, CASE WHEN $8 THEN now() END) RETURNING *`,
      [sess.orcid, authorId, type, workIds, otherId, note, autoApply ? "approved" : "pending", autoApply]
    );
    if (autoApply) await applyAuthorReport(rows[0], sess.orcid);
    res.json({ id: rows[0].id, status: rows[0].status, applied: autoApply });
  } catch (e) {
    console.error("POST /api/author-reports failed:", e);
    res.status(500).json({ error: "Failed to submit report" });
  }
});

// Public: the approved corrections for one author profile.
app.get("/api/author-overrides/:authorId", async (req, res) => {
  const authorId = authorTailOf(req.params.authorId);
  if (!isAuthorTail(authorId)) return res.json({ excluded_work_ids: [], merged_author_ids: [] });
  try {
    const { rows } = await pool.query(`SELECT kind, value FROM author_profile_overrides WHERE author_id=$1`, [authorId]);
    res.json({
      excluded_work_ids: rows.filter(r => r.kind === "exclude_work").map(r => r.value),
      merged_author_ids: rows.filter(r => r.kind === "merge_author").map(r => r.value),
    });
  } catch (_) {
    res.json({ excluded_work_ids: [], merged_author_ids: [] });
  }
});

async function requireAdmin(req, res) {
  const sess = await getSession(req);
  if (!sess) { res.status(401).json({ error: "Not signed in" }); return null; }
  if (!ADMIN_ORCID || sess.orcid !== ADMIN_ORCID) { res.status(403).json({ error: "Forbidden" }); return null; }
  return sess;
}

app.get("/api/admin/author-reports", async (req, res) => {
  const sess = await requireAdmin(req, res); if (!sess) return;
  const status = ["pending", "approved", "rejected"].includes(req.query.status) ? req.query.status : "pending";
  const { rows } = await pool.query(
    `SELECT r.*, u.name AS reporter_name FROM author_reports r LEFT JOIN users u ON u.orcid = r.orcid
     WHERE r.status=$1 ORDER BY r.created_at DESC LIMIT 200`, [status]
  );
  res.json({ reports: rows.map(r => ({ ...r, openalex_text: openAlexCorrectionText(r) })) });
});

app.post("/api/admin/author-reports/:id", async (req, res) => {
  const sess = await requireAdmin(req, res); if (!sess) return;
  const action = String(req.body?.action || "");
  if (!["approve", "reject"].includes(action)) return res.status(400).json({ error: "action must be approve or reject" });
  const { rows } = await pool.query(
    `UPDATE author_reports SET status=$2, reviewed_at=now() WHERE id=$1 AND status='pending' RETURNING *`,
    [Number(req.params.id) || 0, action === "approve" ? "approved" : "rejected"]
  );
  if (!rows.length) return res.status(404).json({ error: "No pending report with that id" });
  if (action === "approve") await applyAuthorReport(rows[0], sess.orcid);
  res.json({ ok: true, status: rows[0].status });
});

/* ---------------------------
   Saved-search alerts
----------------------------*/
const SAVED_SEARCH_MAX_PER_USER = 25;
const SAVED_SEARCH_LOOKBACK_DAYS = 60; // catches papers indexed late, after their publication date
const SAVED_SEARCH_STALE_HOURS = 12;
const SAVED_SEARCH_COLS = `id, query, new_count, new_items, last_checked_at, last_error, created_at`;

// OpenAlex's "added since" filter (from_created_date) is paid-plan only —
// confirmed live ("Plan upgrade required") — so this asks for recent
// publication dates instead and relies on seen_ids to never repeat a paper.
async function fetchSavedSearchCandidates(query) {
  const since = new Date(Date.now() - SAVED_SEARCH_LOOKBACK_DAYS * 86400000).toISOString().slice(0, 10);
  const qs = new URLSearchParams({
    search: query,
    filter: `from_publication_date:${since}`,
    sort: "publication_date:desc",
    per_page: "50",
    select: "id,display_name,publication_year,publication_date,primary_location,authorships",
    mailto: OPENALEX_MAILTO,
  });
  if (OPENALEX_API_KEY) qs.set("api_key", OPENALEX_API_KEY);
  const data = await fetchJSONTimeout(`${OPENALEX}/works?${qs.toString()}`, {}, OPENALEX_TIMEOUT_MS);
  return (data.results || []).map(w => ({
    id: String(w.id || "").replace(/^https?:\/\/openalex\.org\//i, ""),
    title: w.display_name || "Untitled",
    date: w.publication_date || null,
    year: w.publication_year ?? null,
    venue: w.primary_location?.source?.display_name || null,
    authors: (w.authorships || []).slice(0, 3).map(a => a?.author?.display_name).filter(Boolean).join(", "),
  })).filter(w => w.id);
}

async function refreshSavedSearch(row) {
  const candidates = await fetchSavedSearchCandidates(row.query);
  if (!row.baselined) {
    // First successful check: everything currently matching counts as
    // already seen, so alerts only ever show papers that appear after saving.
    await pool.query(
      `UPDATE saved_searches SET baselined=TRUE, seen_ids=$2, new_items='[]', new_count=0, last_checked_at=now(), last_error=NULL WHERE id=$1`,
      [row.id, candidates.map(c => c.id)]
    );
    return;
  }
  const seen = new Set(row.seen_ids || []);
  const pending = new Map((row.new_items || []).map(i => [i.id, i]));
  for (const c of candidates) if (!seen.has(c.id) && !pending.has(c.id)) pending.set(c.id, c);
  const items = [...pending.values()].sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).slice(0, 100);
  await pool.query(
    `UPDATE saved_searches SET new_items=$2, new_count=$3, last_checked_at=now(), last_error=NULL WHERE id=$1`,
    [row.id, JSON.stringify(items), items.length]
  );
}

const _savedSearchRefreshing = new Set();
async function refreshStaleSavedSearches(orcid, { force = false } = {}) {
  if (_savedSearchRefreshing.has(orcid)) return; // one pass per user at a time
  _savedSearchRefreshing.add(orcid);
  try {
    const { rows } = await pool.query(
      `SELECT * FROM saved_searches WHERE orcid=$1
         AND ($2 OR last_checked_at IS NULL OR last_checked_at < now() - make_interval(hours => $3))
       ORDER BY last_checked_at NULLS FIRST LIMIT 5`,
      [orcid, force, SAVED_SEARCH_STALE_HOURS]
    );
    for (const row of rows) {
      try { await refreshSavedSearch(row); }
      catch (e) {
        await pool.query(`UPDATE saved_searches SET last_checked_at=now(), last_error=$2 WHERE id=$1`,
          [row.id, String(e?.message || e).slice(0, 300)]).catch(() => {});
      }
    }
  } finally {
    _savedSearchRefreshing.delete(orcid);
  }
}

app.get("/api/saved-searches", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  try {
    await refreshStaleSavedSearches(sess.orcid);
    const { rows } = await pool.query(
      `SELECT ${SAVED_SEARCH_COLS} FROM saved_searches WHERE orcid=$1 ORDER BY new_count DESC, created_at DESC`,
      [sess.orcid]
    );
    res.json({ searches: rows });
  } catch (e) {
    console.error("GET /api/saved-searches failed:", e);
    res.status(500).json({ error: "Failed to load saved searches" });
  }
});

app.post("/api/saved-searches", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const query = String(req.body?.query || "").trim().replace(/\s+/g, " ");
  if (!query || query.length > 300) return res.status(400).json({ error: "A search query (up to 300 characters) is required" });
  try {
    const { rows: cnt } = await pool.query(`SELECT count(*)::int AS n FROM saved_searches WHERE orcid=$1`, [sess.orcid]);
    const { rows } = await pool.query(
      `INSERT INTO saved_searches (orcid, query) VALUES ($1,$2)
       ON CONFLICT (orcid, query) DO UPDATE SET query=EXCLUDED.query
       RETURNING *, (xmax = 0) AS inserted`,
      [sess.orcid, query]
    );
    const row = rows[0];
    if (row.inserted && cnt[0].n >= SAVED_SEARCH_MAX_PER_USER) {
      await pool.query(`DELETE FROM saved_searches WHERE id=$1`, [row.id]);
      return res.status(400).json({ error: `You can save up to ${SAVED_SEARCH_MAX_PER_USER} searches — remove one first` });
    }
    if (!row.baselined) {
      try { await refreshSavedSearch(row); }
      catch (e) { await pool.query(`UPDATE saved_searches SET last_error=$2 WHERE id=$1`, [row.id, String(e?.message || e).slice(0, 300)]); }
    }
    const { rows: out } = await pool.query(`SELECT ${SAVED_SEARCH_COLS} FROM saved_searches WHERE id=$1`, [row.id]);
    res.json({ search: out[0], already_saved: !row.inserted });
  } catch (e) {
    console.error("POST /api/saved-searches failed:", e);
    res.status(500).json({ error: "Failed to save search" });
  }
});

app.post("/api/saved-searches/:id/seen", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const { rowCount } = await pool.query(
    `UPDATE saved_searches
       SET seen_ids = (SELECT COALESCE(array_agg(x), '{}') FROM (
             SELECT x FROM unnest(seen_ids || ARRAY(SELECT jsonb_array_elements(new_items)->>'id')) AS x
             ORDER BY length(x) DESC, x DESC LIMIT 2000) s),
           new_items='[]', new_count=0
     WHERE id=$1 AND orcid=$2`,
    [Number(req.params.id) || 0, sess.orcid]
  );
  if (!rowCount) return res.status(404).json({ error: "Saved search not found" });
  res.json({ ok: true });
});

app.delete("/api/saved-searches/:id", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const { rowCount } = await pool.query(`DELETE FROM saved_searches WHERE id=$1 AND orcid=$2`, [Number(req.params.id) || 0, sess.orcid]);
  if (!rowCount) return res.status(404).json({ error: "Saved search not found" });
  res.json({ ok: true });
});

/* ---------------------------
   Personal API tokens (for the MCP server / programmatic access)
----------------------------*/
const API_TOKEN_PREFIX = "se_live_";
function hashApiToken(raw) {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

// GET /api/tokens — list this user's tokens. Never returns the raw token
// (impossible to — only the hash is stored) or the hash itself, just enough
// to recognize/manage them (label, scope, when made, when last used).
app.get("/api/tokens", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  try {
    const { rows } = await pool.query(
      `SELECT id, label, scope, created_at, last_used_at, revoked_at
       FROM api_tokens WHERE orcid=$1 ORDER BY created_at DESC`,
      [sess.orcid]
    );
    res.json(rows);
  } catch (e) {
    console.error("GET /api/tokens failed:", e);
    res.status(500).json({ error: "Failed to load tokens" });
  }
});

// POST /api/tokens — create a token. Returns the raw value exactly once;
// only its hash is ever persisted. scope defaults to "read"; the caller
// must explicitly opt into "read_write" (the only tool that checks for it
// is se_library_add — read tools work under either scope).
app.post("/api/tokens", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  try {
    const label = String(req.body?.label || "").trim().slice(0, 80) || "Untitled token";
    const scope = req.body?.scope === "read_write" ? "read_write" : "read";
    const raw = API_TOKEN_PREFIX + crypto.randomBytes(32).toString("hex");
    const tokenHash = hashApiToken(raw);
    const { rows } = await pool.query(
      `INSERT INTO api_tokens (orcid, token_hash, label, scope)
       VALUES ($1,$2,$3,$4) RETURNING id, label, scope, created_at`,
      [sess.orcid, tokenHash, label, scope]
    );
    // The only time the raw token is ever sent anywhere — the client must
    // show/copy it now, it cannot be retrieved again after this response.
    res.json({ ...rows[0], token: raw });
  } catch (e) {
    console.error("POST /api/tokens failed:", e);
    res.status(500).json({ error: "Failed to create token" });
  }
});

app.delete("/api/tokens/:id", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  try {
    await pool.query(
      `UPDATE api_tokens SET revoked_at=now() WHERE id=$1 AND orcid=$2 AND revoked_at IS NULL`,
      [Number(req.params.id), sess.orcid]
    );
    res.json({ ok: true });
  } catch (e) {
    console.error("DELETE /api/tokens/:id failed:", e);
    res.status(500).json({ error: "Failed to revoke token" });
  }
});

// Resolves a raw bearer token (from an Authorization header) to the orcid
// that owns it — used by the MCP endpoint, not by the browser-session auth
// path above. Returns null for anything invalid/revoked, same shape as
// getSession() returning null, so callers can treat "no valid credential"
// uniformly. Updates last_used_at on every successful resolution (fire-
// and-forget — not worth blocking the request on).
async function resolveApiToken(raw) {
  if (!raw || !raw.startsWith(API_TOKEN_PREFIX)) return null;
  try {
    const tokenHash = hashApiToken(raw);
    const { rows } = await pool.query(
      `SELECT id, orcid, scope FROM api_tokens WHERE token_hash=$1 AND revoked_at IS NULL`,
      [tokenHash]
    );
    if (!rows.length) return null;
    pool.query(`UPDATE api_tokens SET last_used_at=now() WHERE id=$1`, [rows[0].id]).catch(() => {});
    return { orcid: rows[0].orcid, scope: rows[0].scope };
  } catch (e) {
    console.error("resolveApiToken failed:", e);
    return null;
  }
}

/* ---------------------------
   MCP server — lets an AI agent act as a signed-in user (read-only, for
   now — see the api_tokens.scope column above; a write scope can be added
   later once this path is trusted). Authenticated by an Authorization:
   Bearer <se_live_...> header, never a browser session cookie. Each
   request builds a fresh, stateless McpServer instance (sessionIdGenerator:
   undefined) whose tool handlers close over that request's already-
   resolved orcid — matches the SDK's own "stateless Streamable HTTP"
   example, appropriate here since every tool call is a self-contained,
   independently-authenticated read.
----------------------------*/
function buildMcpServer(tokenInfo) {
  const orcid = tokenInfo.orcid;
  const server = new McpServer({ name: "scienceecosystem", version: "1.0.0" }, { capabilities: {} });

  server.registerTool("se_search_papers", {
    description: "Search ScienceEcosystem/OpenAlex for papers by keyword. Returns title, year, venue, DOI, citation count, and an open-access PDF URL when one exists.",
    inputSchema: {
      query: z.string().describe("Search terms — supports quoted phrases and AND/OR, same as the site's search box"),
      per_page: z.number().int().min(1).max(25).optional().describe("Max results, default 10"),
    },
  }, async ({ query, per_page }) => {
    const qs = new URLSearchParams({ search: query, per_page: String(per_page || 10) });
    if (!qs.has("mailto")) qs.set("mailto", OPENALEX_MAILTO);
    if (OPENALEX_API_KEY) qs.set("api_key", OPENALEX_API_KEY);
    const data = await fetchJSONTimeout(`${OPENALEX}/works?${qs.toString()}`, {}, OPENALEX_TIMEOUT_MS);
    const results = (data.results || []).map(w => ({
      id: (w.id || "").replace(/^https?:\/\/openalex\.org\//i, ""),
      title: w.display_name || w.title || null,
      year: w.publication_year ?? null,
      venue: w.primary_location?.source?.display_name || w.host_venue?.display_name || null,
      doi: w.doi ? normalizeDoi(w.doi) : null,
      cited_by_count: w.cited_by_count ?? 0,
      oa_url: w.open_access?.oa_url || w.best_oa_location?.pdf_url || null,
    }));
    return { content: [{ type: "text", text: JSON.stringify({ count: data.meta?.count ?? results.length, results }, null, 2) }] };
  });

  server.registerTool("se_get_paper", {
    description: "Get full details for one paper by OpenAlex id (e.g. W2133688117) or DOI.",
    inputSchema: { id: z.string().describe("OpenAlex work id or a DOI (bare, doi: prefixed, or a full doi.org URL)") },
  }, async ({ id }) => {
    const doi = normalizeDoi(id);
    const lookup = /^W\d+$/i.test(id.trim()) ? id.trim() : (doi ? `doi:${doi}` : id.trim());
    const qs = new URLSearchParams();
    if (OPENALEX_API_KEY) qs.set("api_key", OPENALEX_API_KEY);
    qs.set("mailto", OPENALEX_MAILTO);
    const w = await fetchJSONTimeout(`${OPENALEX}/works/${encodeURIComponent(lookup)}?${qs.toString()}`, {}, OPENALEX_TIMEOUT_MS);
    const abstract = w.abstract_inverted_index
      ? (() => { const words = []; Object.entries(w.abstract_inverted_index).forEach(([word, pos]) => pos.forEach(p => { words[p] = word; })); return words.join(" "); })()
      : null;
    const paper = {
      id: (w.id || "").replace(/^https?:\/\/openalex\.org\//i, ""),
      title: w.display_name || w.title || null,
      authors: (w.authorships || []).map(a => a?.author?.display_name).filter(Boolean),
      year: w.publication_year ?? null,
      venue: w.primary_location?.source?.display_name || w.host_venue?.display_name || null,
      doi: w.doi ? normalizeDoi(w.doi) : null,
      cited_by_count: w.cited_by_count ?? 0,
      abstract,
      oa_url: w.open_access?.oa_url || w.best_oa_location?.pdf_url || null,
    };
    return { content: [{ type: "text", text: JSON.stringify(paper, null, 2) }] };
  });

  server.registerTool("se_cite", {
    description: "Get a formatted citation for a paper by DOI, in a given style.",
    inputSchema: {
      doi: z.string().describe("The paper's DOI"),
      style: z.enum(["apa", "mla", "chicago", "harvard", "vancouver", "ieee", "nature"]).optional().describe("Citation style, default apa"),
    },
  }, async ({ doi, style }) => {
    try {
      const { text } = await citeDoi(doi, style || "apa");
      return { content: [{ type: "text", text }] };
    } catch (e) {
      const msg = e instanceof CiteError ? e.message : "Failed to render citation";
      return { content: [{ type: "text", text: `Could not generate citation: ${msg}` }], isError: true };
    }
  });

  server.registerTool("se_library_list", {
    description: "List the signed-in user's saved library items (title, DOI, year, venue, authors, tags). "
      + "Prefer passing `query` to search titles/tags for something specific rather than paging through "
      + "everything — a library can hold hundreds of items, and this returns at most `limit` per call "
      + "(default 50, max 200). Check `total` in the response and use `offset` to page through the rest "
      + "if you genuinely need more than one page. Pass `collection_id` (get it from se_collections_list "
      + "first) to list only items filed into a specific folder — this is the reliable way to answer "
      + "\"what's in my X folder,\" rather than approximating it with a keyword search.",
    inputSchema: {
      query: z.string().optional().describe("Filter to items whose title or tags contain this text (case-insensitive). Omit to list everything."),
      collection_id: z.number().int().optional().describe("Only list items actually filed in this collection/folder — get the id from se_collections_list"),
      limit: z.number().int().min(1).max(200).optional().describe("Max items to return, default 50"),
      offset: z.number().int().min(0).optional().describe("Items to skip — for paging past the first `limit`"),
    },
  }, async ({ query, collection_id, limit, offset }) => {
    const lim = Math.min(Math.max(Number(limit) || 50, 1), 200);
    const off = Math.max(Number(offset) || 0, 0);
    const params = [orcid];
    let where = "orcid=$1 AND deleted_at IS NULL";
    if (query && query.trim()) {
      params.push(`%${query.trim()}%`);
      where += ` AND (title ILIKE $${params.length} OR EXISTS (SELECT 1 FROM unnest(tags) t WHERE t ILIKE $${params.length}))`;
    }
    if (collection_id != null) {
      params.push(Number(collection_id));
      where += ` AND EXISTS (SELECT 1 FROM collection_items ci WHERE ci.collection_id=$${params.length} AND ci.paper_id=library_items.id)`;
    }
    const countRes = await pool.query(`SELECT count(*) FROM library_items WHERE ${where}`, params);
    const pageParams = [...params, lim, off];
    const { rows } = await pool.query(
      `SELECT id, title, doi, year, venue, authors, tags, item_type
       FROM library_items WHERE ${where} ORDER BY title LIMIT $${pageParams.length - 1} OFFSET $${pageParams.length}`,
      pageParams
    );
    const result = { total: Number(countRes.rows[0].count), returned: rows.length, offset: off, items: rows };
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  });

  server.registerTool("se_library_search_fulltext", {
    description: "Full-text search inside the PDFs attached to the user's own library items — searches the actual PDF body text, not just titles/abstracts.",
    inputSchema: { query: z.string().describe("Search terms") },
  }, async ({ query }) => {
    const { rows } = await pool.query(
      `SELECT paper_id,
              ts_headline('english', full_text, plainto_tsquery('english', $2),
                'MaxFragments=1, MaxWords=25, MinWords=10') AS snippet
       FROM library_pdfs
       WHERE orcid=$1 AND search_vector @@ plainto_tsquery('english', $2)
       LIMIT 50`,
      [orcid, query]
    );
    return { content: [{ type: "text", text: JSON.stringify(rows, null, 2) }] };
  });

  server.registerTool("se_collections_list", {
    description: "List the signed-in user's library folders/collections (including ones shared with them). "
      + "Use the returned `id` with se_library_list's `collection_id` param to list exactly what's filed in "
      + "one of these folders, rather than approximating it with a keyword search.",
    inputSchema: {},
  }, async () => {
    const { rows } = await pool.query(
      `SELECT DISTINCT c.id, c.name, c.parent_id,
              CASE WHEN c.orcid=$1 THEN 'owner' ELSE cm.role END AS role
       FROM collections c
       LEFT JOIN collection_members cm ON cm.collection_id=c.id AND cm.orcid=$1 AND cm.accepted_at IS NOT NULL
       WHERE (c.orcid=$1 OR cm.orcid=$1) AND c.deleted_at IS NULL
       ORDER BY c.name`,
      [orcid]
    );
    return { content: [{ type: "text", text: JSON.stringify(rows, null, 2) }] };
  });

  server.registerTool("se_profile_get", {
    description: "Get the signed-in user's own ScienceEcosystem profile (name, bio, ORCID, research areas, links).",
    inputSchema: {},
  }, async () => {
    const row = await getUser(orcid);
    return { content: [{ type: "text", text: JSON.stringify(row || {}, null, 2) }] };
  });

  server.registerTool("se_check_paper", {
    description: "Check whether a paper has been retracted, via OpenAlex's retraction tracking — useful before citing it.",
    inputSchema: { id: z.string().describe("OpenAlex work id or DOI") },
  }, async ({ id }) => {
    const doi = normalizeDoi(id);
    const lookup = /^W\d+$/i.test(id.trim()) ? id.trim() : (doi ? `doi:${doi}` : id.trim());
    const qs = new URLSearchParams({ select: "id,display_name,doi,is_retracted" });
    if (OPENALEX_API_KEY) qs.set("api_key", OPENALEX_API_KEY);
    qs.set("mailto", OPENALEX_MAILTO);
    const w = await fetchJSONTimeout(`${OPENALEX}/works/${encodeURIComponent(lookup)}?${qs.toString()}`, {}, OPENALEX_TIMEOUT_MS);
    const result = {
      id: (w.id || "").replace(/^https?:\/\/openalex\.org\//i, ""),
      title: w.display_name || null,
      doi: w.doi ? normalizeDoi(w.doi) : null,
      is_retracted: !!w.is_retracted,
    };
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  });

  server.registerTool("se_journal_lookup", {
    description: "Look up a journal's trust signals for a submission or citation decision: ScienceEcosystem's own JTI (openness/recognition/scale/integrity score), Scimago SJR + quartile (when imported), and predatory-publishing/DOAJ checks.",
    inputSchema: { name: z.string().describe("Journal name") },
  }, async ({ name }) => {
    const qs = new URLSearchParams({ search: name, filter: "type:journal", per_page: "1" });
    qs.set("select", "id,display_name,is_oa,is_in_doaj,works_count,summary_stats,issn_l,host_organization_name");
    if (OPENALEX_API_KEY) qs.set("api_key", OPENALEX_API_KEY);
    qs.set("mailto", OPENALEX_MAILTO);
    const data = await fetchJSONTimeout(`${OPENALEX}/sources?${qs.toString()}`, {}, OPENALEX_TIMEOUT_MS);
    const src = data.results && data.results[0];
    if (!src) return { content: [{ type: "text", text: JSON.stringify({ found: false }, null, 2) }] };

    // Same formula as scripts/components.js's computeJournalTrustIndex —
    // kept in sync manually, not imported, since that file is browser-only.
    const isDoaj = !!src.is_in_doaj, isOa = !!src.is_oa;
    const citedness = +(src.summary_stats?.["2yr_mean_citedness"] || 0);
    const works = +(src.works_count || 0);
    const type = String(src.type || "").toLowerCase();
    const openness = isDoaj ? 30 : isOa ? 20 : 0;
    const recognition = citedness > 0 ? Math.min(40, Math.round(40 * Math.log10(1 + citedness) / Math.log10(101))) : 0;
    const scale = works > 0 ? Math.min(15, Math.round(15 * Math.log10(1 + works) / Math.log10(100001))) : 0;
    const isPreprintOrRepo = type.includes("repository") || type.includes("preprint");
    const integrity = isPreprintOrRepo ? 0 : (isDoaj || isOa ? 15 : 10);
    const total = openness + recognition + scale + integrity;
    const grade = total >= 85 ? "Excellent" : total >= 70 ? "Good" : total >= 50 ? "Fair" : total >= 30 ? "Limited" : "Poor";

    let scimago = null;
    if (src.issn_l) {
      const { rows } = await pool.query(
        `SELECT sjr, sjr_best_quartile FROM journal_scimago_rankings WHERE issn=$1`,
        [String(src.issn_l).replace(/[^0-9Xx]/g, "").toUpperCase()]
      );
      if (rows.length) scimago = { sjr: rows[0].sjr != null ? Number(rows[0].sjr) : null, quartile: rows[0].sjr_best_quartile };
    }

    let integrityCheck = null;
    try {
      integrityCheck = await checkJournalIntegrity({ journalName: name, issnL: src.issn_l || "" });
    } catch (_) { /* best-effort — omit if it fails, don't fail the whole tool call */ }

    const result = {
      found: true,
      name: src.display_name,
      publisher: src.host_organization_name || null,
      is_oa: !!src.is_oa,
      is_in_doaj: !!src.is_in_doaj,
      works_count: works,
      jti: { total, grade },
      scimago,
      integrity_check: integrityCheck ? {
        verdict: integrityCheck.verdict,
        score: integrityCheck.score,
        on_predatory_list: integrityCheck.onPredatoryList,
        flags: integrityCheck.flags,
      } : null,
    };
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  });

  server.registerTool("se_check_reproducibility", {
    description: "Check a paper's open code/data and 'living paper' status — whether its key claims are linked to (and, at the strongest tier, CI-verified against) the actual code/data that produced them. Useful for judging how much to trust a paper's reported numbers before relying on them.",
    inputSchema: { id: z.string().describe("OpenAlex work id or DOI") },
  }, async ({ id }) => {
    const doi = normalizeDoi(id);
    const lookup = /^W\d+$/i.test(id.trim()) ? id.trim() : (doi ? `doi:${doi}` : id.trim());
    const qs0 = new URLSearchParams();
    if (OPENALEX_API_KEY) qs0.set("api_key", OPENALEX_API_KEY);
    qs0.set("mailto", OPENALEX_MAILTO);
    const w = await fetchJSONTimeout(`${OPENALEX}/works/${encodeURIComponent(lookup)}?${qs0.toString()}`, {}, OPENALEX_TIMEOUT_MS);
    const workDoi = w.doi ? normalizeDoi(w.doi) : (doi || null);
    const title = w.display_name || w.title || "";
    const authors = (w.authorships || []).slice(0, 3).map(a => a?.author?.display_name).filter(Boolean).join(", ");
    const openAlexId = (w.id || "").replace(/^https?:\/\/openalex\.org\//i, "");

    // Same artifact-discovery endpoint paper.html's own sidebar uses —
    // covers structured DataCite/Crossref relations AND a publisher-page
    // text scrape (catches a repo only named in a Data Availability
    // statement, the common case a structured-only lookup would miss).
    const artifactsQs = new URLSearchParams();
    if (workDoi) artifactsQs.set("doi", workDoi);
    if (title) artifactsQs.set("title", title);
    if (authors) artifactsQs.set("authors", authors);
    if (openAlexId) artifactsQs.set("id", openAlexId);
    let artifacts = [];
    try {
      // A cold call can download and parse the paper's actual PDF for
      // reference/data-availability extraction — genuinely slower than a
      // typical lookup. Confirmed live: a 10s timeout aborted this on a
      // fresh server process for a real paper, silently returning an
      // empty artifact list. 25s gives it room; a tool call is expected
      // to take longer than a page-render request would tolerate anyway.
      const r = await fetchWithTimeout(`http://127.0.0.1:${PORT}/api/paper/artifacts?${artifactsQs.toString()}`, {}, 25000);
      if (r.ok) artifacts = await r.json();
    } catch (_) { /* best-effort */ }
    // /api/paper/artifacts alone misses a repo that's only named in the
    // manuscript's own Data Availability text (not a structured DataCite/
    // Crossref relation) — the common case. Confirmed live this tool
    // otherwise reported code_available:false for a paper with a real,
    // working GitHub repo. /api/paper/links (the publisher-page scrape)
    // is what actually finds that; same fallback already applied to
    // paper.js/pdf-reader.js's own research-object harvesting.
    if (workDoi && !artifacts.some(a => a.url && /github\.com\//i.test(a.url))) {
      try {
        const lr = await fetchWithTimeout(`http://127.0.0.1:${PORT}/api/paper/links?doi=${encodeURIComponent(workDoi)}`, {}, 10000);
        if (lr.ok) {
          const links = await lr.json();
          (links || []).forEach(l => { if (l.url && !artifacts.some(a => a.url === l.url)) artifacts.push({ provenance: "Publisher page", type: "Other", url: l.url }); });
        }
      } catch (_) { /* best-effort */ }
    }

    const codeLinks = artifacts.filter(a => a.type === "Software" || /github\.com|gitlab\.com/i.test(a.url || ""));
    const dataLinks = artifacts.filter(a => a.type === "Dataset");

    let livingPaper = null;
    const ghHit = artifacts.find(a => a.url && /github\.com\//i.test(a.url));
    if (ghHit) {
      const m = ghHit.url.match(/github\.com\/([^\/]+)\/([^\/#?]+)/i);
      if (m) {
        const repo = `${m[1]}/${m[2]}`;
        try {
          const lr = await fetchWithTimeout(`http://127.0.0.1:${PORT}/api/paper/living-evidence?repo=${encodeURIComponent(repo)}`, {}, 10000);
          if (lr.ok) {
            const ld = await lr.json();
            if (ld.tier && ld.tier !== "none") livingPaper = { repo, tier: ld.tier };
          }
        } catch (_) { /* best-effort */ }
      }
    }

    const result = {
      id: openAlexId, doi: workDoi, title,
      is_open_access: !!w.open_access?.is_oa,
      code_available: codeLinks.length > 0,
      code_links: codeLinks.map(a => a.url),
      data_available: dataLinks.length > 0,
      data_links: dataLinks.map(a => a.url),
      living_paper: livingPaper,
    };
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  });

  server.registerTool("se_followed_updates", {
    description: "New papers from the journals and authors the signed-in user follows, most recent first — a standing 'what's new since I last checked' digest, using the same follow lists as the site's own follow feed.",
    inputSchema: {
      since_days: z.number().int().min(1).max(365).optional().describe("Only include papers published within this many days, default 30"),
      limit: z.number().int().min(1).max(100).optional().describe("Max papers to return, default 25"),
    },
  }, async ({ since_days, limit }) => {
    const [authors, sources] = await Promise.all([followsList(orcid), followedSourcesList(orcid)]);
    if (!authors.length && !sources.length) {
      return { content: [{ type: "text", text: JSON.stringify({ note: "Not following any authors or journals yet.", results: [] }, null, 2) }] };
    }
    const days = Math.min(Math.max(Number(since_days) || 30, 1), 365);
    const lim = Math.min(Math.max(Number(limit) || 25, 1), 100);
    const fromDate = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);

    const fetchRecent = async (filterKey, ids) => {
      if (!ids.length) return [];
      const qs = new URLSearchParams({
        filter: `${filterKey}:${ids.join("|")},from_publication_date:${fromDate}`,
        sort: "publication_date:desc", per_page: String(lim),
        select: "id,display_name,authorships,publication_year,publication_date,doi,primary_location,open_access",
      });
      if (OPENALEX_API_KEY) qs.set("api_key", OPENALEX_API_KEY);
      qs.set("mailto", OPENALEX_MAILTO);
      try {
        const data = await fetchJSONTimeout(`${OPENALEX}/works?${qs.toString()}`, {}, OPENALEX_TIMEOUT_MS);
        return data.results || [];
      } catch (_) { return []; }
    };

    const [fromAuthors, fromSources] = await Promise.all([
      fetchRecent("author.id", authors.map(a => a.author_id)),
      fetchRecent("locations.source.id", sources.map(s => s.source_id)),
    ]);

    const seen = new Set();
    const merged = [...fromAuthors, ...fromSources].filter(w => {
      if (seen.has(w.id)) return false;
      seen.add(w.id);
      return true;
    }).sort((a, b) => (b.publication_date || "").localeCompare(a.publication_date || "")).slice(0, lim);

    const results = merged.map(w => ({
      id: (w.id || "").replace(/^https?:\/\/openalex\.org\//i, ""),
      title: w.display_name || null,
      authors: (w.authorships || []).map(a => a?.author?.display_name).filter(Boolean),
      year: w.publication_year ?? null,
      published: w.publication_date || null,
      venue: w.primary_location?.source?.display_name || null,
      doi: w.doi ? normalizeDoi(w.doi) : null,
      oa_url: w.open_access?.oa_url || null,
    }));
    return { content: [{ type: "text", text: JSON.stringify({ following: { authors: authors.length, journals: sources.length }, results }, null, 2) }] };
  });

  // Write access — only registered for a "read_write" scoped token, per the
  // explicit decision to ship MCP access read-only first and add write
  // capability once that path was trusted (see api_tokens.scope).
  if (tokenInfo.scope === "read_write") {
    server.registerTool("se_library_add", {
      description: "Save a paper to the signed-in user's ScienceEcosystem library, optionally filing it into a collection/folder.",
      inputSchema: {
        id: z.string().describe("OpenAlex work id or a DOI"),
        collection_id: z.number().int().optional().describe("Also file into this collection — get the id from se_collections_list"),
      },
    }, async ({ id, collection_id }) => {
      const doi = normalizeDoi(id);
      const lookup = /^W\d+$/i.test(id.trim()) ? id.trim() : (doi ? `doi:${doi}` : id.trim());
      const qs = new URLSearchParams();
      if (OPENALEX_API_KEY) qs.set("api_key", OPENALEX_API_KEY);
      qs.set("mailto", OPENALEX_MAILTO);
      const w = await fetchJSONTimeout(`${OPENALEX}/works/${encodeURIComponent(lookup)}?${qs.toString()}`, {}, OPENALEX_TIMEOUT_MS);
      const itemId = (w.id || "").replace(/^https?:\/\/openalex\.org\//i, "") || (doi ? `doi:${doi}` : id.trim());
      const title = w.display_name || w.title || "Untitled";
      const itemDoi = w.doi ? normalizeDoi(w.doi) : (doi || null);
      const year = w.publication_year ?? null;
      const venue = w.primary_location?.source?.display_name || null;
      const authors = (w.authorships || []).map(a => a?.author?.display_name).filter(Boolean).join(", ") || null;
      const itemType = oaItemType(w);
      const extra = oaExtraFields(w, itemType);

      await pool.query(
        `INSERT INTO library_items (orcid, id, title, openalex_id, openalex_url, doi, year, venue, authors, meta_fresh, item_type, extra_fields, meta_checked_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true,$10,$11::jsonb,now())
         ON CONFLICT (orcid, id) DO NOTHING`,
        [orcid, itemId, title, itemId.startsWith("W") ? itemId : null, w.id || null, itemDoi, year, venue, authors, itemType, extra ? JSON.stringify(extra) : null]
      );

      let filedInCollection = false;
      if (collection_id != null) {
        const role = await collectionRole(orcid, Number(collection_id));
        if (role && role !== "viewer") {
          await pool.query(
            `INSERT INTO collection_items (orcid, collection_id, paper_id, title, doi, year, venue, authors, openalex_id, added_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$1)
             ON CONFLICT (collection_id, paper_id) DO NOTHING`,
            [orcid, Number(collection_id), itemId, title, itemDoi, year, venue, authors, itemId.startsWith("W") ? itemId : null]
          );
          filedInCollection = true;
        }
      }

      const result = { saved: true, id: itemId, title, filed_in_collection: filedInCollection };
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    });
  }

  return server;
}

app.post("/mcp", async (req, res) => {
  const authHeader = String(req.headers.authorization || "");
  const raw = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const tokenInfo = await resolveApiToken(raw);
  if (!tokenInfo) {
    return res.status(401).json({ jsonrpc: "2.0", error: { code: -32001, message: "Invalid or missing API token — generate one from your ScienceEcosystem profile settings" }, id: null });
  }
  try {
    const server = buildMcpServer(tokenInfo);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
    res.on("close", () => { transport.close(); server.close(); });
  } catch (e) {
    console.error("MCP request failed:", e);
    if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
  }
});
app.get("/mcp", (_req, res) => res.status(405).json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null }));
app.delete("/mcp", (_req, res) => res.status(405).json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null }));

// Permanent account deletion — GDPR right to erasure
// Cascades to library_items, sessions, followed_authors, pdf_annotations via FK ON DELETE CASCADE
app.delete("/api/account", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  try {
    await clearSession(req, res);
    await pool.query(`DELETE FROM users WHERE orcid = $1`, [sess.orcid]);
    res.json({ ok: true, message: "Account and all associated data deleted." });
  } catch (e) {
    console.error("DELETE /api/account failed:", e);
    res.status(500).json({ error: "Failed to delete account. Please contact info@scienceecosystem.org." });
  }
});

app.get("/api/orcid/record", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  const token = sess.orcid_access_token;
  if (!token) return res.status(403).json({ error: "ORCID access not granted" });
  try {
    const recRes = await fetch(`${ORCID_API_BASE}/${sess.orcid}/record`, {
      headers: {
        "Accept": "application/json",
        "Authorization": `Bearer ${token}`
      }
    });
    if (!recRes.ok) {
      const text = await recRes.text().catch(() => "");
      return res.status(recRes.status).json({ error: text || "ORCID request failed" });
    }
    const record = await recRes.json();
    res.json(record);
  } catch (e) {
    console.error("GET /api/orcid/record failed:", e);
    res.status(500).json({ error: "Failed to load ORCID record" });
  }
});

// Explicit re-sync — for users who signed up before ORCID prefill existed,
// or who've updated their ORCID profile since. Fills blanks only, via the
// same upsertUser() COALESCE pattern the login callback uses — never
// overwrites a field the researcher has already set in settings.
app.post("/api/settings/import-orcid", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  try {
    const recRes = await fetch(`https://pub.orcid.org/v3.0/${sess.orcid}/record`, {
      headers: { "Accept": "application/json" }
    });
    if (!recRes.ok) return res.status(502).json({ error: "Could not reach ORCID" });
    const rec = await recRes.json();
    const prefill = parseOrcidRecord(rec);
    await upsertUser({
      orcid: sess.orcid, name: null, affiliation: prefill.affiliation || null,
      affiliations: prefill.affiliations?.length ? prefill.affiliations : null,
      bio: prefill.bio || null,
      keywords: prefill.keywords?.length ? prefill.keywords : null,
      google_scholar_url: prefill.google_scholar_url || null,
      researchgate_url: prefill.researchgate_url || null,
      semantic_scholar_url: prefill.semantic_scholar_url || null,
      github_url: prefill.github_url || null,
      linkedin_url: prefill.linkedin_url || null,
      twitter_url: prefill.twitter_url || null,
      wos_url: prefill.wos_url || null,
      website_url: prefill.website_url || null,
    });
    const updated = await getUser(sess.orcid);
    res.json({ ok: true, user: updated });
  } catch (e) {
    console.error("POST /api/settings/import-orcid failed:", e);
    res.status(500).json({ error: "Failed to import from ORCID" });
  }
});

app.patch("/api/settings/profile", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  const body = req.body || {};
  const sanitiseUrl = (v) => {
    if (!v) return null;
    const s = String(v).trim();
    return s.startsWith("http://") || s.startsWith("https://") ? s : ("https://" + s);
  };
  const payload = {
    name: body.name || null,
    affiliation: body.affiliation || null,
    affiliations: Array.isArray(body.affiliations) ? body.affiliations.filter(Boolean) : [],
    bio: body.bio || null,
    keywords: Array.isArray(body.keywords) ? body.keywords : [],
    languages: Array.isArray(body.languages) ? body.languages : [],
    links: Array.isArray(body.links) ? body.links : [],
    visibility: body.visibility || "public",
    openalex_author_id: body.openalex_author_id ? String(body.openalex_author_id).trim() : null,
    google_scholar_url:    sanitiseUrl(body.google_scholar_url),
    researchgate_url:      sanitiseUrl(body.researchgate_url),
    semantic_scholar_url:  sanitiseUrl(body.semantic_scholar_url),
    github_url:            sanitiseUrl(body.github_url),
    linkedin_url:          sanitiseUrl(body.linkedin_url),
    twitter_url:           sanitiseUrl(body.twitter_url),
    wos_url:               sanitiseUrl(body.wos_url),
    website_url:           sanitiseUrl(body.website_url),
  };

  // OpenAlex fallback — piggybacks on the user setting their author ID
  // (an action they're already taking), filling keywords/affiliations only
  // if they're still blank in this same save. No extra UI needed.
  if (payload.openalex_author_id && (!payload.keywords.length || !payload.affiliations.length)) {
    try {
      const author = await fetchJSONTimeout(
        `https://api.openalex.org/authors/${encodeURIComponent(payload.openalex_author_id)}`,
        { headers: { "User-Agent": "ScienceEcosystem/1.0 (mailto:info@scienceecosystem.org)" } }, 8000
      );
      if (!payload.keywords.length) {
        const concepts = (author?.x_concepts || []).slice(0, 8).map(c => c.display_name).filter(Boolean);
        if (concepts.length) payload.keywords = concepts;
      }
      if (!payload.affiliations.length) {
        const lkis = Array.isArray(author?.last_known_institutions) ? author.last_known_institutions : [];
        const names = lkis.map(i => i?.display_name).filter(Boolean);
        if (names.length) {
          payload.affiliations = names;
          if (!payload.affiliation) payload.affiliation = names[0];
        }
      }
    } catch (_) {} // fail open — save proceeds without the fallback fill
  }

  try {
    const updated = await updateProfile(sess.orcid, payload);
    res.json(updated || payload);
  } catch (e) {
    console.error("PATCH /api/settings/profile failed:", e);
    res.status(500).json({ error: "Failed to save profile" });
  }
});

// Public profile by ORCID — used by profile.html?orcid=…
// Resolve an OpenAlex author ID to the canonical SE user's ORCID
// Checks primary openalex_author_id AND all merged_claims rows
app.get("/api/profile/openalex/:authorId", async (req, res) => {
  const authorId = String(req.params.authorId || "").trim().toUpperCase()
    .replace(/^HTTPS?:\/\/OPENALEX\.ORG\//i, "");
  if (!authorId) return res.status(400).json({ error: "authorId required" });
  try {
    // Check primary claimed ID
    const primary = await pool.query(
      `SELECT orcid FROM users WHERE UPPER(openalex_author_id) = $1 AND visibility != 'private' LIMIT 1`,
      [authorId]
    );
    if (primary.rowCount) return res.json({ orcid: primary.rows[0].orcid });

    // Check merged additional IDs
    const merged = await pool.query(
      `SELECT mc.orcid FROM merged_claims mc
       JOIN users u ON u.orcid = mc.orcid
       WHERE (UPPER(mc.primary_author_id) = $1 OR UPPER(mc.merged_author_id) = $1)
         AND u.visibility != 'private'
       LIMIT 1`,
      [authorId]
    );
    if (merged.rowCount) return res.json({ orcid: merged.rows[0].orcid });

    // Check claimed additional IDs (extra author IDs a user has attached to
    // their account without going through the explicit "merge" flow — these
    // were being missed here, so profile.html?id=<a claimed-but-not-merged
    // ID> never redirected to the user's canonical profile).
    const claimed = await pool.query(
      `SELECT ca.orcid FROM claimed_authors ca
       JOIN users u ON u.orcid = ca.orcid
       WHERE UPPER(ca.author_id) = $1
         AND u.visibility != 'private'
       LIMIT 1`,
      [authorId]
    );
    if (claimed.rowCount) return res.json({ orcid: claimed.rows[0].orcid });

    res.json({ orcid: null });
  } catch (e) {
    console.error("GET /api/profile/openalex failed:", e);
    res.status(500).json({ error: "Server error" });
  }
});

app.get("/api/profile/orcid/:orcid", async (req, res) => {
  const orcid = req.params.orcid.replace(/^ORCID:/i, "");
  try {
    const row = await getUser(orcid);
    if (!row) return res.status(404).json({ error: "Profile not found" });
    if (row.visibility === "private") return res.status(403).json({ error: "Profile is private" });
    // Strip any sensitive fields before returning
    const { links: _links, languages: _lang, ...pub } = row;
    // Additional author IDs are public — the whole point is that visitors
    // (not just the owner) see the merged publication list. Pulls from both
    // claimed_authors AND merged_claims (getUserAuthorIds unions all three
    // sources) — this used to only check claimed_authors, silently dropping
    // any author ID a user had added via the separate "merge" flow instead.
    const primaryId = (row.openalex_author_id || "").trim();
    const allIds = await getUserAuthorIds(orcid);
    pub.claimed_author_ids = allIds.filter(id => id && id !== primaryId);
    res.json(pub);
  } catch (e) {
    console.error("GET /api/profile/orcid failed:", e);
    res.status(500).json({ error: "Server error" });
  }
});

// ── Avatar upload ────────────────────────────────────────────────────────────
app.post("/api/profile/avatar", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  try {
    const { files } = await parseMultipartForm(req, 8 * 1024 * 1024);
    const file = files.find(f => f.field === "avatar");
    if (!file || !file.buffer.length) return res.status(400).json({ error: "No file received" });
    const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    const ct = (file.contentType || "").toLowerCase();
    if (!allowed.some(t => ct.includes(t.split("/")[1])))
      return res.status(400).json({ error: "Only JPEG, PNG, WebP, or GIF images allowed" });
    const safeOrcid = sess.orcid.replace(/[^a-z0-9-]/gi, "_");
    const key = `avatars/${safeOrcid}.jpg`;
    await uploadToR2(key, file.buffer, "image/jpeg");
    await pool.query("UPDATE users SET avatar_url=$1 WHERE orcid=$2", [`r2:${key}`, sess.orcid]);
    res.json({ ok: true });
  } catch (e) {
    console.error("POST /api/profile/avatar failed:", e);
    res.status(500).json({ error: "Upload failed" });
  }
});

// ── Avatar serve ─────────────────────────────────────────────────────────────
app.get("/api/avatar/:orcid", async (req, res) => {
  try {
    const orcid = decodeURIComponent(req.params.orcid);
    const row = await pool.query("SELECT avatar_url FROM users WHERE orcid=$1", [orcid]);
    const avatarUrl = row.rows[0]?.avatar_url;
    if (!avatarUrl || !avatarUrl.startsWith("r2:")) return res.status(404).end();
    const key = avatarUrl.slice(3);
    const cmd = new GetObjectCommand({ Bucket: R2_BUCKET, Key: key });
    const obj = await r2Client.send(cmd);
    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=86400");
    obj.Body.pipe(res);
  } catch (e) {
    res.status(404).end();
  }
});

// ── Admin stats — only accessible to ADMIN_ORCID ─────────────────────────────
// ?days=N controls the chart and top-pages window (default 30, max 3650 / ~10 yr)
app.get("/api/admin/stats", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  const adminOrcid = ADMIN_ORCID || "";
  if (!adminOrcid || sess.orcid !== adminOrcid) {
    return res.status(403).json({ error: "Forbidden" });
  }

  const days = Math.min(3650, Math.max(1, parseInt(req.query.days || "30", 10) || 30));
  const empty = { rows: [{ count: 0 }] };
  const emptyRows = { rows: [] };

  try {
    const [
      usersTotal, libTotal, libPdfs, annoTotal, followTotal, activeSessions,
      hitsToday, hitsWeek, hitsPeriod, hitsPeriodDaily, kindDaily, kindNames
    ] = await Promise.all([
      pool.query(`SELECT COUNT(*) FROM users`),
      pool.query(`SELECT COUNT(*) FROM library_items WHERE deleted_at IS NULL`),
      pool.query(`SELECT COUNT(*) FROM library_pdfs`).catch(() => empty),
      pool.query(`SELECT COUNT(*) FROM pdf_annotations`).catch(() => empty),
      pool.query(`SELECT COUNT(*) FROM followed_authors`).catch(() => empty),
      pool.query(`SELECT COUNT(*) FROM sessions WHERE expires_at > $1`, [Date.now()]),
      pool.query(`SELECT page, hits FROM page_hits WHERE day = CURRENT_DATE ORDER BY hits DESC LIMIT 20`).catch(() => emptyRows),
      pool.query(`SELECT page, SUM(hits) AS hits FROM page_hits WHERE day >= CURRENT_DATE - 6 GROUP BY page ORDER BY hits DESC LIMIT 20`).catch(() => emptyRows),
      pool.query(`SELECT page, SUM(hits) AS hits FROM page_hits WHERE day >= CURRENT_DATE - ($1::int) GROUP BY page ORDER BY hits DESC LIMIT 20`, [days - 1]).catch(() => emptyRows),
      pool.query(`SELECT day::text, SUM(hits) AS hits FROM page_hits WHERE day >= CURRENT_DATE - ($1::int) GROUP BY day ORDER BY day`, [days - 1]).catch(() => emptyRows),
      pool.query(`SELECT day::text, kind, SUM(hits) AS hits FROM page_hits_by_kind WHERE day >= CURRENT_DATE - ($1::int) GROUP BY day, kind ORDER BY day`, [days - 1]).catch(() => emptyRows),
      pool.query(`SELECT kind, name, SUM(hits) AS hits FROM page_hits_by_kind WHERE day >= CURRENT_DATE - ($1::int) AND kind <> 'people' GROUP BY kind, name ORDER BY hits DESC LIMIT 40`, [days - 1]).catch(() => emptyRows)
    ]);

    // All-time totals
    const allTimeResult  = await pool.query(`SELECT COALESCE(SUM(hits),0) AS hits FROM page_hits`).catch(() => ({ rows: [{ hits: 0 }] }));
    const allTimeTotal   = Number(allTimeResult.rows[0].hits);
    const firstDayResult = await pool.query(`SELECT MIN(day)::text AS first FROM page_hits`).catch(() => ({ rows: [{ first: null }] }));
    const firstDay       = firstDayResult.rows[0]?.first || null;

    // New users this week / month (from created_at if available, else session proxy)
    const newUsersWeek  = await pool.query(
      `SELECT COUNT(*) FROM users WHERE created_at >= NOW() - INTERVAL '7 days'`
    ).catch(() => empty);
    const newUsersMonth = await pool.query(
      `SELECT COUNT(*) FROM users WHERE created_at >= NOW() - INTERVAL '30 days'`
    ).catch(() => empty);

    // Engagement
    const engagedUsers = await pool.query(
      `SELECT COUNT(DISTINCT orcid) FROM library_items WHERE deleted_at IS NULL`
    ).catch(() => empty);
    const avgLibSize = await pool.query(
      `SELECT ROUND(AVG(cnt),1) AS avg FROM (SELECT COUNT(*) AS cnt FROM library_items WHERE deleted_at IS NULL GROUP BY orcid) t`
    ).catch(() => ({ rows: [{ avg: 0 }] }));

    // User growth by week (last 12 weeks)
    const userGrowth = await pool.query(
      `SELECT TO_CHAR(DATE_TRUNC('week', created_at), 'YYYY-MM-DD') AS week, COUNT(*) AS count
       FROM users WHERE created_at IS NOT NULL AND created_at >= NOW() - INTERVAL '12 weeks'
       GROUP BY DATE_TRUNC('week', created_at) ORDER BY DATE_TRUNC('week', created_at)`
    ).catch(() => emptyRows);

    // Library saves by week (last 12 weeks)
    const saveGrowth = await pool.query(
      `SELECT TO_CHAR(DATE_TRUNC('week', created_at), 'YYYY-MM-DD') AS week, COUNT(*) AS count
       FROM library_items WHERE deleted_at IS NULL AND created_at IS NOT NULL AND created_at >= NOW() - INTERVAL '12 weeks'
       GROUP BY DATE_TRUNC('week', created_at) ORDER BY DATE_TRUNC('week', created_at)`
    ).catch(() => emptyRows);

    // Top saved papers across all users
    const topPapers = await pool.query(
      `SELECT title, id, COUNT(*) AS saves
       FROM library_items WHERE deleted_at IS NULL AND title IS NOT NULL
       GROUP BY title, id ORDER BY saves DESC LIMIT 10`
    ).catch(() => emptyRows);

    // Follows growth by week
    const followGrowth = await pool.query(
      `SELECT TO_CHAR(DATE_TRUNC('week', created_at), 'YYYY-MM-DD') AS week, COUNT(*) AS count
       FROM followed_authors WHERE created_at >= NOW() - INTERVAL '12 weeks'
       GROUP BY DATE_TRUNC('week', created_at) ORDER BY DATE_TRUNC('week', created_at)`
    ).catch(() => emptyRows);

    // Items per user distribution (for grant narrative)
    const libDistrib = await pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE cnt = 0)   AS zero,
         COUNT(*) FILTER (WHERE cnt BETWEEN 1 AND 4) AS one_to_four,
         COUNT(*) FILTER (WHERE cnt BETWEEN 5 AND 19) AS five_to_nineteen,
         COUNT(*) FILTER (WHERE cnt >= 20)  AS twenty_plus
       FROM (
         SELECT u.orcid, COUNT(li.id) AS cnt
         FROM users u LEFT JOIN library_items li ON li.orcid = u.orcid AND li.deleted_at IS NULL
         GROUP BY u.orcid
       ) t`
    ).catch(() => ({ rows: [{ zero: 0, one_to_four: 0, five_to_nineteen: 0, twenty_plus: 0 }] }));

    res.json({
      users: {
        total:        Number(usersTotal.rows[0].count),
        newThisWeek:  Number(newUsersWeek.rows[0].count),
        newThisMonth: Number(newUsersMonth.rows[0].count),
        engaged:      Number(engagedUsers.rows[0].count),
        avgLibSize:   Number(avgLibSize.rows[0]?.avg || 0),
        growth:       userGrowth.rows.map(r => ({ week: r.week, count: Number(r.count) })),
        libDistrib:   libDistrib.rows[0]
      },
      content: {
        libraryItems: Number(libTotal.rows[0].count),
        pdfsStored:   Number(libPdfs.rows[0].count),
        annotations:  Number(annoTotal.rows[0].count),
        follows:      Number(followTotal.rows[0].count),
        saveGrowth:   saveGrowth.rows.map(r => ({ week: r.week, count: Number(r.count) })),
        followGrowth: followGrowth.rows.map(r => ({ week: r.week, count: Number(r.count) })),
        topPapers:    topPapers.rows.map(r => ({ title: r.title, id: r.id, saves: Number(r.saves) }))
      },
      sessions:     { active: Number(activeSessions.rows[0].count) },
      allTimeViews: allTimeTotal,
      firstDay,
      days,
      traffic: {
        today:      hitsToday.rows.map(r => ({ page: r.page, hits: Number(r.hits) })),
        thisWeek:   hitsWeek.rows.map(r => ({ page: r.page, hits: Number(r.hits) })),
        thisPeriod: hitsPeriod.rows.map(r => ({ page: r.page, hits: Number(r.hits) })),
        daily:      hitsPeriodDaily.rows.map(r => ({ day: r.day, hits: Number(r.hits) })),
        // Split by kind of visitor; days before 2026-12-17 have no split.
        kindDaily:  kindDaily.rows.map(r => ({ day: r.day, kind: r.kind, hits: Number(r.hits) })),
        crawlers:   kindNames.rows.map(r => ({ kind: r.kind, name: r.name, hits: Number(r.hits) }))
      }
    });
  } catch (e) {
    console.error("GET /api/admin/stats failed:", e);
    res.status(500).json({ error: "Stats query failed" });
  }
});

app.get("/api/library", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  res.json(await libraryList(sess.orcid));
});

app.post("/api/library", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  const { id, title, doi } = req.body || {};
  if (!id || !title) return res.status(400).json({ error: "id and title required" });

  const normDoi = (s) => String(s || "").toLowerCase()
    .replace(/^doi:/i, "").replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").trim();
  const cleanDoi = normDoi(doi);

  // DOI-based dedup: if a paper with the same DOI already exists, skip insert
  if (cleanDoi) {
    const { rows } = await pool.query(
      `SELECT id FROM library_items WHERE orcid=$1
       AND doi IS NOT NULL AND lower(doi)=$2 LIMIT 1`,
      [sess.orcid, cleanDoi]
    );
    if (rows.length) return res.status(200).json({ ok: true, duplicate: true, existing_id: rows[0].id });
  }

  await pool.query(
    `INSERT INTO library_items (orcid, id, title, doi)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (orcid, id) DO UPDATE SET
       doi = COALESCE(EXCLUDED.doi, library_items.doi)`,
    [sess.orcid, String(id), String(title), cleanDoi || null]
  );
  res.status(201).json({ ok: true });
});

// Quick-add a paper by pasting a DOI, doi.org URL, or OpenAlex work ID/URL.
app.post("/api/library/add-by-doi", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  try {
    const raw = String(req.body?.identifier || "").trim();
    if (!raw) return res.status(400).json({ error: "identifier required" });
    const collectionId = Number(req.body?.collectionId) || null;

    // Files the given/resolved item into the requested collection, if any —
    // used both for a brand-new item and one that already existed (so
    // adding a DOI while a collection is open still lands it there).
    const fileIntoCollection = async (idForCollection, m) => {
      if (!collectionId) return;
      const role = await collectionRole(sess.orcid, collectionId);
      if (role !== "owner" && role !== "editor") return;
      await pool.query(
        `INSERT INTO collection_items (collection_id, paper_id, orcid, title, doi, year, venue, authors, openalex_id, added_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$3)
         ON CONFLICT (collection_id, paper_id) DO NOTHING`,
        [collectionId, idForCollection, sess.orcid, m?.title || null, m?.doi || null, m?.year || null, m?.venue || null, m?.authors || null, m?.openalex_id || null]
      );
    };

    const doi = normalizeDoi(raw);
    let idTail;
    if (/^10\.\d{4,9}\//.test(doi)) {
      idTail = `doi:${doi}`;
    } else if (/openalex\.org\/W\d+/i.test(raw) || /^W\d+$/i.test(raw)) {
      idTail = normalizeOpenAlexId(raw);
    } else {
      return res.status(400).json({ error: "Enter a DOI (e.g. 10.1000/xyz123), a doi.org link, or an OpenAlex work ID" });
    }

    const meta = await hydrateWorkMeta(idTail);
    const itemId = meta.openalex_url ? normalizeOpenAlexId(meta.openalex_url) : (meta.doi ? `doi:${meta.doi}` : idTail);

    if (meta.doi) {
      const { rows } = await pool.query(
        `SELECT id, title, year, venue, authors, openalex_id FROM library_items WHERE orcid=$1 AND doi IS NOT NULL AND lower(doi)=lower($2) LIMIT 1`,
        [sess.orcid, meta.doi]
      );
      if (rows.length) {
        await fileIntoCollection(rows[0].id, { ...rows[0], doi: meta.doi });
        return res.json({ ok: true, duplicate: true, existing_id: rows[0].id });
      }
    }

    await pool.query(
      `INSERT INTO library_items (
        orcid, id, title, openalex_id, openalex_url, doi, year, venue, authors,
        cited_by, abstract, pdf_url, item_type, extra_fields, meta_fresh
      )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,TRUE)
       ON CONFLICT (orcid, id) DO UPDATE SET
         title=EXCLUDED.title, openalex_id=EXCLUDED.openalex_id,
         openalex_url=EXCLUDED.openalex_url, doi=EXCLUDED.doi, year=EXCLUDED.year,
         venue=EXCLUDED.venue, authors=EXCLUDED.authors, cited_by=EXCLUDED.cited_by,
         abstract=EXCLUDED.abstract, pdf_url=EXCLUDED.pdf_url,
         item_type=EXCLUDED.item_type, extra_fields=EXCLUDED.extra_fields, meta_fresh=TRUE`,
      [sess.orcid, itemId, meta.title, itemId, meta.openalex_url, meta.doi,
       meta.year, meta.venue, meta.authors, meta.cited_by, meta.abstract, meta.pdf_url,
       meta.item_type, meta.extra_fields ? JSON.stringify(meta.extra_fields) : null]
    );
    await fileIntoCollection(itemId, { ...meta, id: itemId });
    res.json({ ok: true, item: { id: itemId, ...meta } });
  } catch (e) {
    console.error("POST /api/library/add-by-doi failed:", e);
    res.status(500).json({ error: "Could not find that paper. Check the identifier and try again." });
  }
});

// ---- Save a plain web page (no DOI) as a library item, Zotero-style ----
// SSRF guard (isPrivateAddress, safe agents): see server/safe-fetch.js.

function normalizeWebUrl(raw) {
  let u;
  try { u = new URL(String(raw || "").trim()); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  u.hash = "";
  return u;
}

function decodeHtmlEntities(str) {
  return String(str || "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => { try { return String.fromCodePoint(+n); } catch { return ""; } })
    .replace(/\s+/g, " ").trim();
}

function metaContent(html, names) {
  for (const n of names) {
    const re1 = new RegExp(`<meta[^>]+(?:name|property)=["']${n}["'][^>]*content=(["'])(.*?)\\1`, "i");
    const re2 = new RegExp(`<meta[^>]+content=(["'])(.*?)\\1[^>]*(?:name|property)=["']${n}["']`, "i");
    const m = html.match(re1) || html.match(re2);
    if (m && m[2].trim()) return decodeHtmlEntities(m[2]);
  }
  return "";
}

async function fetchPageMetadata(startUrl) {
  let url = startUrl;
  for (let hop = 0; hop < 4; hop++) {
    // IP-literal hosts never go through the agent's DNS lookup, so check them here.
    const bareHost = url.hostname.replace(/^\[|\]$/g, "");
    if (net.isIP(bareHost) && isPrivateAddress(bareHost)) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const r = await fetch(url.href, {
        redirect: "manual",
        signal: ctrl.signal,
        agent: url.protocol === "https:" ? safeHttpsAgent : safeHttpAgent,
        headers: { "User-Agent": "ScienceEcosystem-LinkSaver/1.0 (+https://scienceecosystem.org)", "Accept": "text/html,application/xhtml+xml" },
      });
      if (r.status >= 300 && r.status < 400 && r.headers.get("location")) {
        const next = normalizeWebUrl(new URL(r.headers.get("location"), url).href);
        if (!next) return null;
        url = next;
        continue;
      }
      if (!r.ok) return null;
      const ct = String(r.headers.get("content-type") || "");
      if (!/html|xml/i.test(ct)) return { finalUrl: url.href, title: "", contentType: ct };
      let html = "";
      let bytes = 0;
      for await (const chunk of r.body) {
        bytes += chunk.length;
        html += chunk.toString("utf8");
        if (bytes > 400_000) break;
      }
      const titleTag = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "";
      const authors = [...html.matchAll(/<meta[^>]+name=["']citation_author["'][^>]*content=(["'])(.*?)\1/gi)].map(m => decodeHtmlEntities(m[2])).filter(Boolean);
      const date = metaContent(html, ["citation_publication_date", "citation_date", "article:published_time", "datePublished", "date"]);
      return {
        finalUrl: url.href,
        title: metaContent(html, ["citation_title", "og:title", "twitter:title"]) || decodeHtmlEntities(titleTag),
        site: metaContent(html, ["og:site_name", "citation_journal_title", "application-name"]),
        authors: authors.length ? authors.join(", ") : metaContent(html, ["author", "article:author"]),
        year: (date.match(/(19|20)\d{2}/) || [])[0] || null,
        description: metaContent(html, ["og:description", "description", "twitter:description"]),
      };
    } finally { clearTimeout(timer); }
  }
  return null;
}

// Body: { url, title?, authors?, site?, year?, description?, collectionId? }
// Client-supplied fields (e.g. from the extension, which reads the live page)
// win; the server only fetches the page when no title was provided.
app.post("/api/library/add-web", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  try {
    const body = req.body || {};
    const u = normalizeWebUrl(body.url);
    if (!u) return res.status(400).json({ error: "Enter a valid http(s) web address" });

    const clean = (v, n) => String(v || "").replace(/\s+/g, " ").trim().slice(0, n);
    let title = clean(body.title, 500);
    let authors = clean(body.authors, 1000);
    let site = clean(body.site, 200);
    let year = Number(body.year) || null;
    let description = clean(body.description, 4000);
    let finalUrl = u.href;

    if (!title) {
      let meta = null;
      try { meta = await fetchPageMetadata(u); } catch (_) { meta = null; }
      if (meta) {
        finalUrl = meta.finalUrl || finalUrl;
        title = clean(meta.title, 500);
        authors = authors || clean(meta.authors, 1000);
        site = site || clean(meta.site, 200);
        year = year || (meta.year ? Number(meta.year) : null);
        description = description || clean(meta.description, 4000);
      }
    }
    const host = new URL(finalUrl).hostname.replace(/^www\./, "");
    if (!title) title = host + (u.pathname !== "/" ? u.pathname : "");
    if (!site) site = host;

    const keyUrl = new URL(finalUrl);
    keyUrl.hash = "";
    const key = keyUrl.href.replace(/\/$/, "").toLowerCase();
    const itemId = "url:" + crypto.createHash("sha1").update(key).digest("hex").slice(0, 16);

    const dup = await pool.query(
      `SELECT id FROM library_items WHERE orcid=$1 AND id=$2 AND deleted_at IS NULL LIMIT 1`,
      [sess.orcid, itemId]
    );
    if (dup.rows.length) return res.json({ ok: true, duplicate: true, existing_id: itemId });

    const extra = { url: finalUrl, accessed: new Date().toISOString().slice(0, 10) };
    await pool.query(
      `INSERT INTO library_items (orcid, id, title, year, venue, authors, abstract, item_type, extra_fields, meta_fresh)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'webpage',$8,TRUE)
       ON CONFLICT (orcid, id) DO UPDATE SET deleted_at=NULL`,
      [sess.orcid, itemId, title, year, site, authors || null, description || null, JSON.stringify(extra)]
    );

    const cid = Number(body.collectionId);
    if (cid) {
      const role = await collectionRole(sess.orcid, cid);
      if (role === "owner" || role === "editor") {
        await pool.query(
          `INSERT INTO collection_items (collection_id, paper_id, orcid, title, year, venue, authors, added_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$3)
           ON CONFLICT (collection_id, paper_id) DO NOTHING`,
          [cid, itemId, sess.orcid, title, year, site, authors || null]
        );
      }
    }
    res.status(201).json({ ok: true, item: {
      id: itemId, title, year, venue: site, authors: authors || null, abstract: description || null,
      item_type: "webpage", extra_fields: extra, meta_fresh: true, doi: null,
    } });
  } catch (e) {
    console.error("POST /api/library/add-web failed:", e);
    res.status(500).json({ error: "Could not save that page" });
  }
});

app.patch("/api/library/:id", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  const id = String(req.params.id);
  const body = req.body || {};
  const sets = [], vals = [sess.orcid, id];
  if (Array.isArray(body.tags)) {
    vals.push(body.tags); sets.push(`tags = $${vals.length}`);
  }
  if (typeof body.notes_raw === "string") {
    vals.push(body.notes_raw); sets.push(`notes_raw = $${vals.length}`);
  }
  if (body.deleted_at !== undefined) {
    vals.push(body.deleted_at || null); sets.push(`deleted_at = $${vals.length}`);
  }
  // User-editable metadata fields
  const metaFields = ["title", "authors", "year", "venue", "doi", "abstract", "item_type", "read_status"];
  for (const f of metaFields) {
    if (f in body) {
      let v = body[f] === null || body[f] === "" ? null : body[f];
      if (f === "doi" && v) v = normalizeDoi(v) || null;
      vals.push(f === "year" ? (v ? parseInt(v, 10) : null) : v);
      sets.push(`${f} = $${vals.length}`);
    }
  }
  if ("extra_fields" in body) {
    const ef = body.extra_fields;
    vals.push(ef && typeof ef === "object" ? JSON.stringify(ef) : null);
    sets.push(`extra_fields = $${vals.length}`);
    // The user has set these details by hand: never look them up again
    // (POST /api/items/:id/fill-missing would re-add a field they cleared).
    sets.push(`meta_checked_at = '9999-12-31'::timestamptz`);
  }
  if (!sets.length) return res.status(400).json({ error: "Nothing to update" });
  const { rows } = await pool.query(
    `UPDATE library_items SET ${sets.join(",")} WHERE orcid=$1 AND id=$2 RETURNING *`,
    vals
  );
  res.json(rows[0] || {});
});

app.post("/api/library/merge", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  const { keep_id, trash_id } = req.body || {};
  if (!keep_id || !trash_id || keep_id === trash_id) {
    return res.status(400).json({ error: "keep_id and trash_id required and must differ" });
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Load both items
    const { rows: both } = await client.query(
      `SELECT * FROM library_items WHERE orcid=$1 AND id = ANY($2::text[])`,
      [sess.orcid, [keep_id, trash_id]]
    );
    const keeper = both.find(r => r.id === keep_id);
    const loser  = both.find(r => r.id === trash_id);
    if (!keeper || !loser) { await client.query("ROLLBACK"); return res.status(404).json({ error: "Item not found" }); }

    // Build merged metadata: keeper wins on filled fields, loser fills gaps
    const fillableFields = ["title", "authors", "year", "venue", "doi", "abstract", "pdf_url", "openalex_id", "openalex_url"];
    const mergedSets = [], mergedVals = [sess.orcid, keep_id];
    for (const f of fillableFields) {
      const kv = keeper[f]; const lv = loser[f];
      const keeperEmpty = kv === null || kv === undefined || kv === "";
      if (keeperEmpty && lv !== null && lv !== undefined && lv !== "") {
        mergedVals.push(lv); mergedSets.push(`${f} = $${mergedVals.length}`);
      }
    }
    // Merge tags (union)
    const mergedTags = [...new Set([...(keeper.tags || []), ...(loser.tags || [])])];
    mergedVals.push(mergedTags); mergedSets.push(`tags = $${mergedVals.length}`);

    if (mergedSets.length) {
      await client.query(
        `UPDATE library_items SET ${mergedSets.join(",")} WHERE orcid=$1 AND id=$2`,
        mergedVals
      );
    }

    // Transfer collection memberships from loser to keeper (avoid duplicates)
    const { rows: loserColls } = await client.query(
      `SELECT collection_id FROM collection_items WHERE orcid=$1 AND paper_id=$2`, [sess.orcid, trash_id]
    );
    for (const { collection_id } of loserColls) {
      await client.query(
        `INSERT INTO collection_items (orcid, collection_id, paper_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
        [sess.orcid, collection_id, keep_id]
      );
    }

    // Transfer PDF: if keeper has no local_pdf_path but loser does, move the file reference.
    // Use keeper.local_pdf_path (not a library_pdfs row check) so a stale empty row
    // doesn't silently block the transfer.
    if (!keeper.local_pdf_path && loser.local_pdf_path) {
      // Remove any conflicting stale library_pdfs row on the keeper side first
      // to avoid hitting the UNIQUE(orcid, paper_id) constraint on the UPDATE below.
      await client.query(
        `DELETE FROM library_pdfs WHERE orcid=$1 AND paper_id=$2`,
        [sess.orcid, keep_id]
      );
      const { rows: loserPdf } = await client.query(
        `SELECT 1 FROM library_pdfs WHERE orcid=$1 AND paper_id=$2`, [sess.orcid, trash_id]
      );
      if (loserPdf.length) {
        await client.query(
          `UPDATE library_pdfs SET paper_id=$1 WHERE orcid=$2 AND paper_id=$3`,
          [keep_id, sess.orcid, trash_id]
        );
      }
      // Always copy the path itself regardless of whether library_pdfs had a row
      await client.query(
        `UPDATE library_items SET local_pdf_path=$1 WHERE orcid=$2 AND id=$3`,
        [loser.local_pdf_path, sess.orcid, keep_id]
      );
    }

    // Transfer PDF annotations if keeper has none
    const { rows: keeperAnnot } = await client.query(
      `SELECT 1 FROM pdf_annotations WHERE orcid=$1 AND paper_id=$2`, [sess.orcid, keep_id]
    );
    if (!keeperAnnot.length) {
      await client.query(
        `UPDATE pdf_annotations SET paper_id=$1 WHERE orcid=$2 AND paper_id=$3`,
        [keep_id, sess.orcid, trash_id]
      );
    }

    // Soft-delete loser
    await client.query(
      `UPDATE library_items SET deleted_at=NOW() WHERE orcid=$1 AND id=$2`,
      [sess.orcid, trash_id]
    );

    await client.query("COMMIT");
    res.json({ ok: true, kept: keep_id, trashed: trash_id });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("POST /api/library/merge failed:", err.message);
    res.status(500).json({ error: "Merge failed" });
  } finally {
    client.release();
  }
});

app.get("/api/library/pdf-annotations", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  const paperId = (req.query.paper_id || "").trim();
  if (!paperId) return res.status(400).json({ error: "paper_id required" });
  try {
    const { rows } = await pool.query(
      `SELECT data, pdf_url FROM pdf_annotations WHERE orcid=$1 AND paper_id=$2`,
      [sess.orcid, paperId]
    );
    const raw = rows[0]?.data;
    const annotations = Array.isArray(raw) ? raw : (raw ? JSON.parse(raw) : []);
    res.json({ annotations, pdf_url: rows[0]?.pdf_url || null });
  } catch (e) {
    res.json({ annotations: [], pdf_url: null });
  }
});

app.post("/api/library/pdf-annotations", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  const { paper_id, pdf_url, annotations } = req.body || {};
  if (!paper_id || !Array.isArray(annotations)) return res.status(400).json({ error: "paper_id and annotations[] required" });
  try {
    await pool.query(
      `INSERT INTO pdf_annotations (orcid, paper_id, pdf_url, data, updated_at)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (orcid, paper_id) DO UPDATE
         SET data = EXCLUDED.data,
             pdf_url = COALESCE(EXCLUDED.pdf_url, pdf_annotations.pdf_url),
             updated_at = now()`,
      [sess.orcid, String(paper_id), pdf_url || null, JSON.stringify(annotations)]
    );
    res.json({ ok: true });
  } catch (e) {
    console.error("POST /api/library/pdf-annotations failed:", e);
    res.status(500).json({ error: String(e?.message || e) });
  }
});

app.get("/api/library/pdf-ocr", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  const paperId = String(req.query.paper_id || "").trim();
  if (!paperId) return res.status(400).json({ error: "paper_id required" });
  try {
    const { rows } = await pool.query(
      `SELECT pages FROM pdf_ocr WHERE orcid=$1 AND paper_id=$2`,
      [sess.orcid, paperId]
    );
    res.json({ pages: rows[0]?.pages || {} });
  } catch (e) {
    res.json({ pages: {} });
  }
});

// One page per request (keeps each body well under express.json's 100kb
// default). Also makes OCR'd text searchable in the library's full-text
// search: if the PDF's own extracted text is essentially empty (a scanned
// PDF — the whole reason OCR ran), full_text is replaced by the combined
// OCR text of every page recognized so far. A mostly-native PDF with a few
// scanned pages keeps its native text untouched.
app.post("/api/library/pdf-ocr", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  const { paper_id, page, text, words } = req.body || {};
  const pageNum = Number(page);
  if (!paper_id || !Number.isInteger(pageNum) || pageNum < 1 || !Array.isArray(words)) {
    return res.status(400).json({ error: "paper_id, page and words[] required" });
  }
  const cleanWords = words.slice(0, 5000)
    .filter(w => Array.isArray(w) && w.length === 5 && typeof w[0] === "string")
    .map(w => [w[0].slice(0, 200), +w[1] || 0, +w[2] || 0, +w[3] || 0, +w[4] || 0]);
  const pageText = String(text || "").slice(0, 100_000);
  try {
    const { rows } = await pool.query(
      `INSERT INTO pdf_ocr (orcid, paper_id, pages, updated_at)
       VALUES ($1, $2, jsonb_build_object($3::text, $4::jsonb), now())
       ON CONFLICT (orcid, paper_id) DO UPDATE
         SET pages = pdf_ocr.pages || jsonb_build_object($3::text, $4::jsonb),
             updated_at = now()
       RETURNING pages`,
      [sess.orcid, String(paper_id), String(pageNum), JSON.stringify({ t: pageText, w: cleanWords })]
    );
    const pages = rows[0]?.pages || {};
    const combined = Object.keys(pages)
      .map(Number).sort((a, b) => a - b)
      .map(n => pages[String(n)]?.t || "")
      .join("\n\n")
      .slice(0, 2_000_000);
    await pool.query(
      `UPDATE library_pdfs SET full_text=$1, ocr_applied=TRUE
       WHERE orcid=$2 AND paper_id=$3
         AND (ocr_applied OR full_text IS NULL OR length(btrim(full_text)) < 200)`,
      [combined, sess.orcid, String(paper_id)]
    );
    res.json({ ok: true });
  } catch (e) {
    console.error("POST /api/library/pdf-ocr failed:", e);
    res.status(500).json({ error: "Failed to save OCR text" });
  }
});

/* ---------------------------
   File attachments API (any file type)
----------------------------*/
const ATTACHMENT_COLS = `id, paper_id, filename, file_size, mime_type, created_at`;

// Shared by "attach to an item" and "drop a file as its own item".
async function readAttachmentUpload(req, res) {
  const { fields, files } = await parseMultipartForm(req, ATTACHMENT_MAX_BYTES + 1024 * 1024);
  const file = (files || []).find(f => f.field === "file") || files?.[0];
  if (!file?.buffer?.length) { res.status(400).json({ error: "file required" }); return null; }
  if (file.size > ATTACHMENT_MAX_BYTES) { res.status(413).json({ error: "File too large (max 50 MB)" }); return null; }
  const filename = safeAttachmentName(file.filename);
  if (BLOCKED_ATTACHMENT_EXT.test(filename)) { res.status(400).json({ error: "Executable files can't be stored in the library" }); return null; }
  return { fields: fields || {}, file, filename };
}

async function insertAttachment(orcid, paperId, filename, file) {
  const storagePath = await storeAttachmentFile(orcid, filename, file.buffer, file.contentType);
  const { rows } = await pool.query(
    `INSERT INTO library_attachments (orcid, paper_id, filename, storage_path, file_size, mime_type)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${ATTACHMENT_COLS}`,
    [orcid, paperId, filename, storagePath, file.size || file.buffer.length, file.contentType || "application/octet-stream"]
  );
  return rows[0];
}

app.get("/api/library/attachments", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const paperId = String(req.query.paper_id || "").trim();
  if (!paperId) return res.status(400).json({ error: "paper_id required" });
  const { rows } = await pool.query(
    `SELECT ${ATTACHMENT_COLS} FROM library_attachments WHERE orcid=$1 AND paper_id=$2 ORDER BY created_at`,
    [sess.orcid, paperId]
  );
  res.json({ attachments: rows });
});

// Attach a file to an existing library item.
app.post("/api/library/attachments", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  try {
    const up = await readAttachmentUpload(req, res); if (!up) return;
    const paperId = String(up.fields.paper_id || "").trim();
    if (!paperId) return res.status(400).json({ error: "paper_id required" });
    const owns = await pool.query(`SELECT 1 FROM library_items WHERE orcid=$1 AND id=$2`, [sess.orcid, paperId]);
    if (!owns.rowCount) return res.status(404).json({ error: "Item not found in your library" });
    res.json({ attachment: await insertAttachment(sess.orcid, paperId, up.filename, up.file) });
  } catch (e) {
    console.error("POST /api/library/attachments failed:", e);
    res.status(500).json({ error: "Failed to attach file" });
  }
});

// A non-PDF file dropped on its own becomes a standalone library item
// (type "file", titled after the file) with the file attached — PDFs keep
// going through /api/library/import-pdf, which can identify the paper.
app.post("/api/library/import-file", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  try {
    const up = await readAttachmentUpload(req, res); if (!up) return;
    const itemId = `file:${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const title = up.filename.replace(/\.[^.]{1,8}$/, "") || up.filename;
    const { rows } = await pool.query(
      `INSERT INTO library_items (orcid, id, title, item_type, meta_fresh)
       VALUES ($1,$2,$3,'file',TRUE)
       RETURNING id, title, item_type, meta_fresh`,
      [sess.orcid, itemId, title]
    );
    const attachment = await insertAttachment(sess.orcid, itemId, up.filename, up.file);
    const collectionId = Number(up.fields.collectionId) || null;
    if (collectionId) {
      const role = await collectionRole(sess.orcid, collectionId);
      if (role === "owner" || role === "editor") {
        await pool.query(
          `INSERT INTO collection_items (collection_id, paper_id, orcid, title, added_by)
           VALUES ($1,$2,$3,$4,$3) ON CONFLICT (collection_id, paper_id) DO NOTHING`,
          [collectionId, itemId, sess.orcid, title]
        );
      }
    }
    res.json({ item: { ...rows[0], attachment_count: 1 }, attachment });
  } catch (e) {
    console.error("POST /api/library/import-file failed:", e);
    res.status(500).json({ error: "Failed to import file" });
  }
});

// Always delivered as a download, never displayed inline — an uploaded
// .html/.svg opened inline could otherwise run script. R2 files come from a
// short-lived signed URL on R2's own domain (with the same forced-download
// header); local dev files are streamed by this handler.
app.get("/api/library/attachments/:id/download", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const { rows } = await pool.query(
    `SELECT filename, storage_path, mime_type FROM library_attachments WHERE id=$1 AND orcid=$2`,
    [Number(req.params.id) || 0, sess.orcid]
  );
  if (!rows.length) return res.status(404).json({ error: "File not found" });
  const { filename, storage_path: storagePath, mime_type: mime } = rows[0];
  const disposition = `attachment; filename="${filename.replace(/["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
  try {
    if (storagePath.startsWith("r2:")) {
      if (!r2Client) return res.status(503).json({ error: "File storage unavailable" });
      const signedUrl = await getSignedUrl(
        r2Client,
        new GetObjectCommand({ Bucket: R2_BUCKET, Key: storagePath.slice(3), ResponseContentDisposition: disposition, ResponseContentType: mime || "application/octet-stream" }),
        { expiresIn: 300 }
      );
      return res.redirect(302, signedUrl);
    }
    const safe = ensureSafePath(attachmentDir, storagePath);
    res.setHeader("Content-Disposition", disposition);
    res.setHeader("Content-Type", "application/octet-stream");
    res.sendFile(safe, err => { if (err && !res.headersSent) res.status(404).json({ error: "File missing from storage" }); });
  } catch (e) {
    console.error("attachment download failed:", e);
    if (!res.headersSent) res.status(500).json({ error: "Failed to download file" });
  }
});

app.delete("/api/library/attachments/:id", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const { rows } = await pool.query(
    `DELETE FROM library_attachments WHERE id=$1 AND orcid=$2 RETURNING storage_path`,
    [Number(req.params.id) || 0, sess.orcid]
  );
  if (!rows.length) return res.status(404).json({ error: "File not found" });
  await deleteAttachmentFile(rows[0].storage_path).catch(e => console.warn("attachment delete:", e?.message || e));
  res.json({ ok: true });
});

app.delete("/api/library/:id", async (req, res, next) => {
  // DELETE /api/library/pdf (remove an item's PDF) is registered further down:
  // without this it landed here as "delete the item with id 'pdf'" — nothing
  // was removed, yet the page was told it worked (the stuck "Remove PDF").
  if (req.params.id === "pdf") return next();
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  await libraryDel(sess.orcid, String(req.params.id));
  res.status(204).end();
});

app.delete("/api/library", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  await libraryClear(sess.orcid);
  res.status(204).end();
});

/* ---------------------------
   Library PDFs API
----------------------------*/
app.post("/api/library/pdf", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  try {
    const { fields, files } = await parseMultipartForm(req, 50 * 1024 * 1024);
    const paperId = String(fields?.paper_id || "").trim();
    if (!paperId) return res.status(400).json({ error: "paper_id required" });
    const file = (files || []).find(f => f.field === "file") || files?.[0];
    if (!file?.buffer?.length) return res.status(400).json({ error: "file required" });

    const filename = file.filename || "upload.pdf";
    const extOk = filename.toLowerCase().endsWith(".pdf");
    const mimeOk = String(file.contentType || "").toLowerCase() === "application/pdf";
    if (!extOk && !mimeOk) return res.status(400).json({ error: "Only PDF files allowed" });
    if (file.size > 50 * 1024 * 1024) return res.status(400).json({ error: "File too large" });
    if (!isValidPdfBuffer(file.buffer)) return res.status(400).json({ error: "File is not a valid PDF" });

    const { storagePath, filename: fname, urlPath } = await storePdfFile(sess.orcid, paperId, file.buffer, file.contentType);

    await pool.query(
      `INSERT INTO library_pdfs (orcid, paper_id, filename, storage_path, file_size, mime_type, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (orcid, paper_id) DO UPDATE SET
         filename=EXCLUDED.filename,
         storage_path=EXCLUDED.storage_path,
         file_size=EXCLUDED.file_size,
         mime_type=EXCLUDED.mime_type,
         source=EXCLUDED.source`,
      [sess.orcid, paperId, fname, storagePath, file.size, file.contentType || "application/pdf", "upload"]
    );
    await pool.query(
      `UPDATE library_items SET local_pdf_path=$1 WHERE orcid=$2 AND id=$3`,
      [urlPath || storagePath, sess.orcid, paperId]
    );
    extractAndStorePdfText(sess.orcid, paperId, file.buffer); // fire-and-forget
    res.json({ ok: true, paper_id: paperId });
  } catch (e) {
    console.error("POST /api/library/pdf failed:", e);
    res.status(500).json({ error: "Failed to upload PDF" });
  }
});

async function sendLibraryPdf(res, orcid, paperId) {
  const { rows } = await pool.query(
    `SELECT storage_path FROM library_pdfs WHERE orcid=$1 AND paper_id=$2`,
    [orcid, paperId]
  );
  let storagePath = rows[0]?.storage_path || null;
  if (!storagePath) {
    const fallback = await pool.query(
      `SELECT local_pdf_path FROM library_items WHERE orcid=$1 AND id=$2`,
      [orcid, paperId]
    );
    storagePath = fallback.rows[0]?.local_pdf_path || null;
  }
  if (!storagePath) {
    try {
      const safePaper = String(paperId).replace(/[^\w.\-]/g, "_");
      const userDir = path.join(pdfUploadDir, orcid);
      const files = await fsp.readdir(userDir).catch(() => []);
      const matches = files.filter(f => f.toLowerCase().endsWith(".pdf") && f.includes(safePaper + "_"));
      if (matches.length) {
        let newest = null;
        let newestMtime = 0;
        for (const fname of matches) {
          const full = path.join(userDir, fname);
          try {
            const st = await fsp.stat(full);
            if (st.mtimeMs > newestMtime) {
              newestMtime = st.mtimeMs;
              newest = full;
            }
          } catch {}
        }
        if (newest) {
          storagePath = newest;
          const urlPath = `/uploads/pdfs/${orcid}/${path.basename(newest)}`;
          await pool.query(
            `INSERT INTO library_pdfs (orcid, paper_id, filename, storage_path, file_size, mime_type, source)
             VALUES ($1,$2,$3,$4,$5,$6,$7)
             ON CONFLICT (orcid, paper_id) DO UPDATE SET
               filename=EXCLUDED.filename,
               storage_path=EXCLUDED.storage_path,
               file_size=EXCLUDED.file_size,
               mime_type=EXCLUDED.mime_type`,
            [orcid, paperId, path.basename(newest), storagePath, null, "application/pdf", "upload"]
          );
          await pool.query(
            `UPDATE library_items SET local_pdf_path=$1 WHERE orcid=$2 AND id=$3`,
            [urlPath, orcid, paperId]
          );
        }
      }
    } catch {}
  }
  if (!storagePath) return res.status(404).json({ error: "PDF not found" });

  // R2-stored PDF
  if (storagePath.startsWith("r2:")) {
    const key = storagePath.slice(3);
    return streamFromR2(res, orcid, paperId, key);
  }

  // Legacy: filesystem path (will ENOENT on Render, triggers cleanup)
  try {
    let candidate = storagePath;
    if (!path.isAbsolute(candidate)) {
      const rel = candidate.startsWith("/") ? candidate.slice(1) : candidate;
      candidate = path.join(staticRoot, rel);
    }
    const safePath = ensureSafePath(pdfUploadDir, candidate);
    return res.sendFile(safePath, async err => {
      if (err) {
        if (err.code === "ENOENT") {
          await clearBrokenPdf(orcid, paperId);
          return res.status(404).json({ error: "PDF no longer available — the file was lost on server restart. Please re-save using the browser extension." });
        }
        console.error("sendFile error:", err);
        return res.status(500).json({ error: "Failed to load PDF" });
      }
    });
  } catch (e) {
    return res.status(404).json({ error: "PDF not found" });
  }
}

app.get("/api/library/pdf", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const paperId = String(req.query?.paper_id || "");
  if (!paperId) return res.status(400).json({ error: "paper_id required" });
  return sendLibraryPdf(res, sess.orcid, paperId);
});

app.get("/api/library/pdf/:paperId", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const paperId = String(req.params.paperId || "");
  return sendLibraryPdf(res, sess.orcid, paperId);
});

// Full-text search inside the caller's own saved PDFs — a separate,
// server-backed complement to library-page.js's existing instant,
// in-memory title/author/venue/abstract/tags filter (that data's already
// loaded client-side; PDF body text isn't, and could be large, so this
// stays server-side and is queried on demand). ts_headline gives a real
// snippet showing WHERE the match came from, not just a yes/no hit.
app.get("/api/library/search-pdfs", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const q = String(req.query?.q || "").trim();
  if (!q) return res.json([]);
  try {
    const { rows } = await pool.query(
      `SELECT paper_id,
              ts_headline('english', full_text, plainto_tsquery('english', $2),
                'MaxFragments=1, MaxWords=25, MinWords=10') AS snippet
       FROM library_pdfs
       WHERE orcid=$1 AND search_vector @@ plainto_tsquery('english', $2)
       LIMIT 50`,
      [sess.orcid, q]
    );
    res.json(rows);
  } catch (e) {
    console.error("GET /api/library/search-pdfs failed:", e);
    res.status(500).json({ error: "Search failed" });
  }
});

// Removing an item's PDF always ends with the item having no PDF: the
// database rows are cleared even when deleting the stored file fails (a
// failed file delete used to stop here with a 500, leaving the item stuck
// showing "Remove PDF" for a file that may already be gone). A file left
// behind in storage is only logged.
async function removeLibraryPdf(orcid, paperId) {
  const { rows } = await pool.query(
    `SELECT id, storage_path FROM library_pdfs WHERE orcid=$1 AND paper_id=$2`,
    [orcid, paperId]
  );
  const item = await pool.query(`SELECT local_pdf_path FROM library_items WHERE orcid=$1 AND id=$2`, [orcid, paperId]);
  const paths = [...new Set([...rows.map(r => r.storage_path), item.rows[0]?.local_pdf_path].filter(Boolean))];
  for (const stored of paths) {
    try {
      if (stored.startsWith("r2:")) await deleteFromR2(stored.slice(3));
      else {
        let candidate = stored;
        if (!path.isAbsolute(candidate)) candidate = path.join(staticRoot, candidate.startsWith("/") ? candidate.slice(1) : candidate);
        await fsp.unlink(ensureSafePath(pdfUploadDir, candidate)).catch(e => { if (e.code !== "ENOENT") throw e; });
      }
    } catch (e) {
      console.warn(`remove PDF ${orcid}/${paperId}: stored file not deleted (${stored}):`, e?.message || e);
    }
  }
  await pool.query(`DELETE FROM library_pdfs WHERE orcid=$1 AND paper_id=$2`, [orcid, paperId]);
  const upd = await pool.query(`UPDATE library_items SET local_pdf_path=NULL WHERE orcid=$1 AND id=$2`, [orcid, paperId]);
  if (!upd.rowCount) console.warn(`remove PDF: no library_items row matched id=${paperId} orcid=${orcid}`);
}

app.delete("/api/library/pdf", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const paperId = String(req.query?.paper_id || "").trim();
  if (!paperId) return res.status(400).json({ error: "paper_id required" });
  try {
    await removeLibraryPdf(sess.orcid, paperId);
    res.json({ ok: true });
  } catch (e) {
    console.error("DELETE /api/library/pdf failed:", e);
    res.status(500).json({ error: "Failed to remove PDF" });
  }
});

app.delete("/api/library/pdf/:paperId", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const paperId = String(req.params.paperId || "");
  try {
    await removeLibraryPdf(sess.orcid, paperId);
    res.json({ ok: true });
  } catch (e) {
    console.error("DELETE /api/library/pdf failed:", e);
    res.status(500).json({ error: "Failed to remove PDF" });
  }
});

/* ---------------------------
   PDF import -> new library item
----------------------------*/
// "Retrieve metadata from PDF" for an item already in the library — re-runs
// the same identification as import on its stored PDF and fills in the
// details, keeping the item's id (so its folders, notes and annotations stay
// attached). Also restores the PDF's searchable text when it's missing.
app.post("/api/library/:id/retrieve-metadata", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const itemId = String(req.params.id || "");
  try {
    const { rows } = await pool.query(
      `SELECT p.storage_path, p.full_text, p.ocr_applied FROM library_pdfs p
       JOIN library_items i ON i.orcid = p.orcid AND i.id = p.paper_id
       WHERE p.orcid=$1 AND p.paper_id=$2`, [sess.orcid, itemId]
    );
    if (!rows.length) return res.status(404).json({ error: "This item has no stored PDF to read" });
    const buffer = await readStoredPdf(rows[0].storage_path);
    const ident = await identifyPdf(buffer, rows[0].full_text);
    if (ident.text.trim() && !rows[0].ocr_applied && !String(rows[0].full_text || "").trim()) {
      await pool.query(`UPDATE library_pdfs SET full_text=$1 WHERE orcid=$2 AND paper_id=$3`, [ident.text.slice(0, 2_000_000), sess.orcid, itemId]);
    }
    if (!ident.work) {
      return res.json({ found: false, doi: ident.doi, no_text: !ident.text.trim() });
    }
    const f = libraryFieldsFromWork(ident.work, ident.doi);
    const { rows: upd } = await pool.query(
      `UPDATE library_items SET title=COALESCE($3,title), openalex_id=$4, openalex_url=$5, doi=$6, year=$7, venue=$8,
         authors=$9, cited_by=$10, abstract=COALESCE($11,abstract), item_type=COALESCE($12,item_type), meta_fresh=TRUE,
         extra_fields=${MERGE_EXTRA_SQL("$13")}, meta_checked_at=now()
       WHERE orcid=$1 AND id=$2 RETURNING id, title, doi, year, venue, authors, openalex_id, item_type, extra_fields`,
      [sess.orcid, itemId, f.title, f.openalex_id, f.openalex_url, f.doi, f.year, f.venue, f.authors, f.cited_by, f.abstract, f.item_type, f.extra_fields ? JSON.stringify(f.extra_fields) : null]
    );
    res.json({ found: true, matched_by: ident.matchedBy, item: upd[0] });
  } catch (e) {
    console.error("POST /api/library/:id/retrieve-metadata failed:", e);
    res.status(500).json({ error: "Could not read the PDF" });
  }
});

app.post("/api/library/import-pdf", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  try {
    const { files, fields } = await parseMultipartForm(req, 50 * 1024 * 1024);
    const file = (files || []).find(f => f.field === "file") || files?.[0];
    if (!file?.buffer?.length) return res.status(400).json({ error: "file required" });
    const collectionId = Number(fields?.collectionId) || null;

    const filename = file.filename || "import.pdf";
    const extOk = filename.toLowerCase().endsWith(".pdf");
    const mimeOk = String(file.contentType || "").toLowerCase() === "application/pdf";
    if (!extOk && !mimeOk) return res.status(400).json({ error: "Only PDF files allowed" });
    if (file.size > 50 * 1024 * 1024) return res.status(400).json({ error: "File too large" });
    if (!isValidPdfBuffer(file.buffer)) return res.status(400).json({ error: "File is not a valid PDF" });

    // Identify the paper: own DOI → arXiv ID → verified title match (see identifyPdf).
    const ident = await identifyPdf(file.buffer);
    const pdfSignals = { text: ident.text, title: ident.infoTitle };
    const doi = ident.doi || "";
    const arxivId = ident.arxivId || "";
    const itemId = doi ? `doi:${doi}` : arxivId ? `arxiv:${arxivId}` : `upload:${Date.now()}`;

    const { storagePath, filename: storedName, urlPath } = await storePdfFile(sess.orcid, itemId, file.buffer, file.contentType);

    let item = {
      id: itemId,
      // embedded title only when it's a real title (not "Microsoft Word - x.docx")
      title: pdfTitleCandidates(ident.infoTitle, "")[0] || filename.replace(/\.pdf$/i, "") || "Imported PDF",
      openalex_id: null,
      openalex_url: null,
      doi: doi || null,
      year: null,
      venue: null,
      authors: null,
      cited_by: null,
      abstract: null,
      pdf_url: null,
      meta_fresh: false
    };
    if (ident.work) {
      const f = libraryFieldsFromWork(ident.work, doi);
      item = { ...item, ...f, title: f.title || item.title, meta_fresh: true };
    }

    await pool.query(
      `INSERT INTO library_items (
        orcid, id, title, openalex_id, openalex_url, doi, year, venue, authors, cited_by, abstract, pdf_url, meta_fresh, item_type, extra_fields
      )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb)
       ON CONFLICT (orcid, id) DO UPDATE SET
         title=EXCLUDED.title,
         openalex_id=EXCLUDED.openalex_id,
         openalex_url=EXCLUDED.openalex_url,
         doi=EXCLUDED.doi,
         year=EXCLUDED.year,
         venue=EXCLUDED.venue,
         authors=EXCLUDED.authors,
         cited_by=EXCLUDED.cited_by,
         abstract=EXCLUDED.abstract,
         meta_fresh=EXCLUDED.meta_fresh,
         item_type=COALESCE(EXCLUDED.item_type, library_items.item_type),
         extra_fields=${MERGE_EXTRA_SQL("EXCLUDED.extra_fields", "library_items.extra_fields")}`,
      [
        sess.orcid, item.id, item.title, item.openalex_id, item.openalex_url, item.doi,
        item.year, item.venue, item.authors, item.cited_by, item.abstract, item.pdf_url, item.meta_fresh, item.item_type || null,
        item.extra_fields ? JSON.stringify(item.extra_fields) : null
      ]
    );

    await pool.query(
      `INSERT INTO library_pdfs (orcid, paper_id, filename, storage_path, file_size, mime_type, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (orcid, paper_id) DO UPDATE SET
         filename=EXCLUDED.filename,
         storage_path=EXCLUDED.storage_path,
         file_size=EXCLUDED.file_size,
         mime_type=EXCLUDED.mime_type,
         source=EXCLUDED.source`,
      [sess.orcid, item.id, storedName, storagePath, file.size, file.contentType || "application/pdf", "import"]
    );
    await pool.query(
      `UPDATE library_items SET local_pdf_path=$1 WHERE orcid=$2 AND id=$3`,
      [urlPath || storagePath, sess.orcid, item.id]
    );
    extractAndStorePdfText(sess.orcid, item.id, file.buffer, pdfSignals.text); // fire-and-forget, reuses the parse above

    if (collectionId) {
      const role = await collectionRole(sess.orcid, collectionId);
      if (role === "owner" || role === "editor") {
        await pool.query(
          `INSERT INTO collection_items (collection_id, paper_id, orcid, title, doi, year, venue, authors, openalex_id, added_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$3)
           ON CONFLICT (collection_id, paper_id) DO NOTHING`,
          [collectionId, item.id, sess.orcid, item.title, item.doi, item.year, item.venue, item.authors, item.openalex_id]
        );
      }
    }

    res.json({ item: { ...item, local_pdf_path: urlPath || storagePath }, pdf_url: urlPath || storagePath });
  } catch (e) {
    console.error("POST /api/library/import-pdf failed:", e);
    res.status(500).json({ error: "Failed to import PDF" });
  }
});

/* ---------------------------
   Zotero integrations
----------------------------*/
app.post("/api/integrations/zotero/connect", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const { zotero_user_id, api_key } = req.body || {};
  if (!zotero_user_id || !api_key) return res.status(400).json({ error: "zotero_user_id and api_key required" });
  try {
    await zoteroFetch(`${ZOTERO_BASE}/users/${zotero_user_id}/items?limit=1`, api_key);
    await pool.query(
      `INSERT INTO zotero_connections (orcid, zotero_user_id, api_key)
       VALUES ($1,$2,$3)
       ON CONFLICT (orcid) DO UPDATE SET zotero_user_id=EXCLUDED.zotero_user_id, api_key=EXCLUDED.api_key`,
      [sess.orcid, String(zotero_user_id), String(api_key)]
    );
    res.json({ ok: true, zotero_user_id: String(zotero_user_id) });
  } catch (e) {
    res.status(400).json({ error: `Zotero validation failed: ${e.message}` });
  }
});

app.patch("/api/integrations/zotero/settings", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const { sync_enabled, sync_pdfs, conflict_resolution } = req.body || {};
  const fields = [];
  const params = [];
  if (sync_enabled !== undefined) { fields.push(`sync_enabled=$${fields.length + 1}`); params.push(!!sync_enabled); }
  if (sync_pdfs !== undefined) { fields.push(`sync_pdfs=$${fields.length + 1}`); params.push(!!sync_pdfs); }
  if (conflict_resolution !== undefined) { fields.push(`conflict_resolution=$${fields.length + 1}`); params.push(String(conflict_resolution)); }
  if (!fields.length) return res.status(400).json({ error: "No settings provided" });
  params.push(sess.orcid);
  await pool.query(
    `UPDATE zotero_connections SET ${fields.join(", ")} WHERE orcid=$${fields.length + 1}`,
    params
  );
  res.json({ ok: true });
});

app.delete("/api/integrations/zotero/disconnect", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  await pool.query(`DELETE FROM zotero_connections WHERE orcid=$1`, [sess.orcid]);
  res.status(204).end();
});

app.get("/api/integrations/zotero/status", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const { rows } = await pool.query(
    `SELECT zotero_user_id, last_sync_version, last_synced_at, sync_enabled, sync_pdfs, conflict_resolution
     FROM zotero_connections WHERE orcid=$1`,
    [sess.orcid]
  );
  if (!rows.length) return res.json({ connected: false });
  const countRes = await pool.query(
    `SELECT COUNT(*)::int AS count FROM library_items WHERE orcid=$1 AND zotero_key IS NOT NULL`,
    [sess.orcid]
  );
  res.json({
    connected: true,
    zotero_user_id: rows[0].zotero_user_id,
    last_sync_version: rows[0].last_sync_version,
    last_synced_at: rows[0].last_synced_at,
    sync_enabled: rows[0].sync_enabled,
    sync_pdfs: rows[0].sync_pdfs,
    conflict_resolution: rows[0].conflict_resolution,
    item_count: countRes.rows[0]?.count ?? 0
  });
});

app.post("/api/integrations/zotero/sync", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  try {
    const result = await syncZoteroForUser(sess.orcid);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: "Sync failed", details: String(e.message || e) });
  }
});

app.get("/api/integrations/zotero/sync/status", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const { rows } = await pool.query(
    `SELECT started_at, finished_at, items_synced, errors
     FROM zotero_sync_log WHERE orcid=$1
     ORDER BY started_at DESC LIMIT 1`,
    [sess.orcid]
  );
  res.json(rows[0] || null);
});

/* ---------------------------
   Trash endpoints (items)
----------------------------*/
app.post("/api/trash/items", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const id = String(req.body?.id || "");
  if (!id) return res.status(400).json({ error: "id required" });
  await pool.query(`UPDATE library_items SET deleted_at = NOW() WHERE orcid = $1 AND id = $2`, [sess.orcid, id]);
  res.json({ ok: true });
});

app.post("/api/trash/collections", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const id = Number(req.body?.id || 0);
  if (!id) return res.status(400).json({ error: "id required" });
  await pool.query(
    `
    WITH RECURSIVE sub AS (
      SELECT id FROM collections WHERE orcid = $1 AND id = $2
      UNION ALL
      SELECT c.id FROM collections c
      INNER JOIN sub s ON c.parent_id = s.id
      WHERE c.orcid = $1
    )
    UPDATE collections SET deleted_at = NOW()
    WHERE orcid = $1 AND id IN (SELECT id FROM sub)
    `,
    [sess.orcid, id]
  );
  res.json({ ok: true });
});

app.post("/api/trash/restore", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const scope = req.body?.scope || null;
  const type = req.body?.type || null;
  const id = String(req.body?.id || "");
  if (scope === "all") {
    await pool.query(`UPDATE library_items SET deleted_at = NULL WHERE orcid = $1`, [sess.orcid]);
    await pool.query(`UPDATE collections SET deleted_at = NULL WHERE orcid = $1`, [sess.orcid]);
    return res.json({ ok: true });
  }
  if (type === "item" && id) {
    await pool.query(`UPDATE library_items SET deleted_at = NULL WHERE orcid = $1 AND id = $2`, [sess.orcid, id]);
    return res.json({ ok: true });
  }
  if (type === "collection" && id) {
    await pool.query(
      `
      WITH RECURSIVE sub AS (
        SELECT id FROM collections WHERE orcid = $1 AND id = $2
        UNION ALL
        SELECT c.id FROM collections c
        INNER JOIN sub s ON c.parent_id = s.id
        WHERE c.orcid = $1
      )
      UPDATE collections SET deleted_at = NULL
      WHERE orcid = $1 AND id IN (SELECT id FROM sub)
      `,
      [sess.orcid, Number(id)]
    );
    return res.json({ ok: true });
  }
  return res.status(400).json({ error: "invalid restore request" });
});

app.post("/api/trash/empty", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  await pool.query(`DELETE FROM library_items WHERE orcid = $1 AND deleted_at IS NOT NULL`, [sess.orcid]);
  await pool.query(`DELETE FROM collections WHERE orcid = $1 AND deleted_at IS NOT NULL`, [sess.orcid]);
  res.json({ ok: true });
});

app.delete("/api/trash/items", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const id = String(req.body?.id || "");
  if (!id) return res.status(400).json({ error: "id required" });
  await libraryDel(sess.orcid, id); // also removes the item's attachment files
  res.json({ ok: true });
});

// Publisher landing links (code/data hosts)
app.get("/api/paper/links", async (req, res) => {
  const { url, doi } = req.query || {};
  const target = url || (doi ? `https://doi.org/${doi}` : null);
  if (!target) return res.status(400).json({ error: "url or doi required" });
  try {
    const r = await fetch(target, {
      headers: { "User-Agent":"ScienceEcosystemBot/1.0 (+https://scienceecosystem.org)" },
      redirect: "follow"
    });
    // Publisher bot-detection or paywalls → return empty rather than 400
    if (!r.ok) return res.json([]);
    const html = await r.text();
    const links = extractLinks(html);
    const unique = Array.from(new Set(links));
    res.json(unique.map(h=>({ url: h, provenance:"Publisher page" })));
  } catch (e) {
    res.json([]); // network error — just return empty, don't break the page
  }
});

// Server-side DOI backlinks (avoids browser CORS)
async function fetchJSONSafe(url) {
  const r = await fetch(url, { headers: { "Accept": "application/json" } });
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return r.json();
}
function classifyROKind(str) {
  const s = String(str || "").toLowerCase();
  if (s.includes("software") || s.includes("code")) return "Software";
  if (s.includes("dataset") || s.includes("data")) return "Dataset";
  return "Other";
}

// Every paper view asked ~8 outside services (and OpenAlex list calls on
// the budgeted key) again; research objects change slowly → kept 24 h.
const ARTIFACTS_CACHE = new BoundedCache({ name: "artifacts", maxEntries: 3000, maxBytes: 6 * 1024 * 1024 });
app.get("/api/paper/artifacts", async (req, res) => {
  const doiRaw = (req.query?.doi || "").trim();
  const titleRaw = (req.query?.title || "").trim();
  const authorsRaw = (req.query?.authors || "").trim();
  const openAlexId = (req.query?.id || "").trim();
  if (!doiRaw && !titleRaw) return res.status(400).json({ error: "doi or title required" });

  const cacheKey = [doiRaw.toLowerCase(), openAlexId.replace(/^https?:\/\/openalex\.org\//i, "").toUpperCase(), doiRaw ? "" : titleRaw.toLowerCase()].join("|");
  const hit = ARTIFACTS_CACHE.get(cacheKey);
  if (hit && hit.exp > Date.now()) { res.set("Cache-Control", hit.results.length ? "public, max-age=3600" : "public, max-age=300"); return res.json(hit.results); }
  if (visitorKind(req.get("user-agent")).kind !== "people") { res.set("Cache-Control", "no-store"); return res.json([]); }

  try {
    const results = await resolveArtifacts({
      doi: doiRaw,
      title: titleRaw,
      authors: authorsRaw,
      openAlexId,
      minConfidence: 25
    });
    // empty can mean an outside service failed — retry sooner
    ARTIFACTS_CACHE.set(cacheKey, { results, exp: Date.now() + (results.length ? 24 : 2) * 60 * 60 * 1000 });
    // an empty answer may be an outage: don't let browsers hold it an hour
    res.set("Cache-Control", results.length ? "public, max-age=3600" : "public, max-age=300");
    return res.json(results);
  } catch (err) {
    console.error("GET /api/paper/artifacts failed:", err);
    return res.status(500).json({ error: String(err?.message || err) });
  }
});

// Resolves whether a GitHub repo has a living paper, at one of three trust
// tiers (ci-verified / author-published / auto-generated) — see
// server/living-paper-cache.js for the full design. Used by both the "Living
// version" chip on paper.html/pdf-viewer.html and living-paper.html itself,
// so all three surfaces agree on the same answer instead of each re-deriving
// it independently.
app.get("/api/paper/living-evidence", async (req, res) => {
  const repo = (req.query?.repo || "").trim();
  if (!repo || !repo.includes("/")) return res.status(400).json({ error: "repo required, as owner/name" });

  try {
    const result = await resolveLivingPaper(pool, repo);
    res.set("Cache-Control", "public, max-age=900");
    return res.json(result);
  } catch (err) {
    console.error("GET /api/paper/living-evidence failed:", err);
    return res.status(500).json({ error: String(err?.message || err) });
  }
});

// Aggressive Open Access resolver
// Abstract fallback — called when OpenAlex has no abstract_inverted_index
// Tries Semantic Scholar → Europe PMC → CrossRef in order
app.get("/api/paper/abstract", async (req, res) => {
  const doi = normalizeDoi(req.query?.doi || "");
  if (!doi) return res.status(400).json({ error: "doi required" });

  const headers = { "User-Agent": "ScienceEcosystem/1.0 (mailto:info@scienceecosystem.org)" };

  // 1. Semantic Scholar (DOI goes in the URL path — encode fully)
  try {
    const s2 = await fetchJSONTimeout(
      `https://api.semanticscholar.org/graph/v1/paper/DOI:${encodeURIComponent(doi)}?fields=abstract`,
      { headers }, 6000
    );
    if (s2?.abstract) return res.json({ abstract: s2.abstract, source: "Semantic Scholar" });
  } catch (_) {}

  // 2. Europe PMC — DOI goes in a query parameter; do NOT encode slashes or EPMC won't match it
  try {
    const epmcUrl = "https://www.ebi.ac.uk/europepmc/webservices/rest/search"
      + "?query=DOI:" + doi           // bare DOI — slashes are fine inside query params
      + "&format=json&resultType=core";
    const epmc = await fetchJSONTimeout(epmcUrl, { headers }, 8000);
    const result = epmc?.resultList?.result?.[0];
    if (result?.abstractText) return res.json({ abstract: result.abstractText, source: "Europe PMC" });
  } catch (_) {}

  // 3. CrossRef (DOI in URL path — encode fully; response often has JATS XML tags)
  try {
    const cr = await fetchJSONTimeout(
      `https://api.crossref.org/works/${encodeURIComponent(doi)}`,
      { headers }, 8000
    );
    const raw = cr?.message?.abstract;
    if (raw) {
      const clean = raw.replace(/<[^>]+>/g, " ").replace(/\s{2,}/g, " ").trim();
      if (clean.length > 30) return res.json({ abstract: clean, source: "CrossRef" });
    }
  } catch (_) {}

  res.status(404).json({ error: "Abstract not available" });
});

app.get("/api/paper/oa", async (req, res) => {
  const doiParam = normalizeDoi(req.query?.doi || "");
  const openalexIdParam = normalizeOpenAlexId(req.query?.openalex_id || "");
  if (!doiParam && !openalexIdParam) {
    return res.status(400).json({ error: "doi or openalex_id required" });
  }

  const cacheKey = (doiParam || (openalexIdParam ? `openalex:${openalexIdParam.toLowerCase()}` : "")).toLowerCase();
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  const sources = [];
  function pushSource(entry) {
    if (!entry) return;
    const pdfUrl = entry.pdf_url || "";
    const landingUrl = entry.landing_url || "";
    if (!pdfUrl && !landingUrl) return;
    sources.push({
      source: entry.source || "Unknown",
      pdf_url: pdfUrl || null,
      landing_url: landingUrl || null,
      license: entry.license || null
    });
  }

  let work = null;
  try {
    if (openalexIdParam) {
      work = await fetchJSONTimeout(`${OPENALEX}/works/${encodeURIComponent(openalexIdParam)}`);
    } else if (doiParam) {
      const doiUrl = `https://doi.org/${encodeURIComponent(doiParam)}`;
      work = await fetchJSONTimeout(`${OPENALEX}/works/${encodeURIComponent(doiUrl)}`);
    }
  } catch (_) {}

  const doiFromWork = normalizeDoi(work?.doi || work?.ids?.doi || "");
  const doi = doiParam || doiFromWork;

  // 1) OpenAlex
  try {
    const best = work?.best_oa_location || null;
    const primary = work?.primary_location || null;
    const pdf = (best && (best.url_for_pdf || best.pdf_url)) || (primary && primary.pdf_url) || null;
    const landing = (best && (best.url || best.landing_page_url)) || (primary && (primary.landing_page_url || primary.url)) || work?.open_access?.oa_url || null;
    if (pdf || landing) {
      pushSource({
        source: "OpenAlex",
        pdf_url: pdf,
        landing_url: landing,
        license: best?.license || work?.open_access?.oa_status || null
      });
    }
  } catch (_) {}

  // 2) Unpaywall
  if (doi) {
    try {
      const up = await fetchJSONTimeout(`https://api.unpaywall.org/v2/${encodeURIComponent(doi)}?email=${encodeURIComponent("info@scienceecosystem.org")}`);
      const best = up?.best_oa_location || null;
      const pdf = best?.url_for_pdf || null;
      const landing = best?.url || null;
      if (pdf || landing) {
        pushSource({ source: "Unpaywall", pdf_url: pdf, landing_url: landing, license: best?.license || null });
      }
    } catch (_) {}
  }

  // 3-9) Parallel sources
  const coreKey = process.env.CORE_API_KEY || "";
  const pmcid = work?.ids?.pmcid || "";
  const arxivId = work?.ids?.arxiv_id || "";
  const preprintNames = [
    "arxiv","biorxiv","medrxiv","chemrxiv","osf preprints","psyarxiv","engrXiv".toLowerCase(),
    "eartharxiv","socarxiv","lawarxiv","paleorxiv","agrixiv","research square","preprints.org","ssrn"
  ];

  // Normalise DOI for comparison: lowercase, strip prefix/URL
  function normDoi(raw) {
    return String(raw || "")
      .toLowerCase()
      .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
      .replace(/^doi:/i, "")
      .trim();
  }
  const normRequestedDoi = normDoi(doi);

  // Guard: only accept a result if its DOI matches what we requested
  function doiMatches(candidateDoi) {
    if (!normRequestedDoi) return true; // no DOI to check against
    const c = normDoi(candidateDoi);
    return c && c === normRequestedDoi;
  }

  const tasks = [
    // CORE — look up by DOI, verify the result DOI matches before accepting
    async () => {
      if (!doi) return null;
      const headers = coreKey ? { "X-API-Key": coreKey } : {};
      const core = await fetchJSONTimeout(
        `https://api.core.ac.uk/v3/search/works?q=doi:%22${encodeURIComponent(doi)}%22&limit=3`,
        { headers }
      );
      const results = Array.isArray(core?.results) ? core.results : [];
      // Only accept a result whose DOI exactly matches
      const hit = results.find(r => doiMatches(r?.doi));
      if (!hit) return null;
      const pdf = hit.downloadUrl || hit.fullTextIdentifier || null;
      if (!pdf) return null;
      return { source: "CORE", pdf_url: pdf, landing_url: hit.fullTextIdentifier || hit.sourceFulltextUrls?.[0] || null };
    },
    // Europe PMC — DOI-exact query, no fuzzy risk
    async () => {
      if (!doi) return null;
      const epmc = await fetchJSONTimeout(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=DOI:${encodeURIComponent(doi)}&format=json&resultType=core`);
      const results = Array.isArray(epmc?.resultList?.result) ? epmc.resultList.result : [];
      for (const r of results) {
        // Verify DOI matches
        if (!doiMatches(r?.doi)) continue;
        const list = Array.isArray(r?.fullTextUrlList?.fullTextUrl) ? r.fullTextUrlList.fullTextUrl : [];
        const oa = list.find(x => String(x?.availability || "").toLowerCase() === "open access");
        if (oa?.url) return { source: "Europe PMC", pdf_url: oa.url, landing_url: r?.pmcHtmlUrl || r?.fullTextUrl || null };
      }
      return null;
    },
    // Semantic Scholar — direct DOI lookup (not a search, no DOI-mismatch risk)
    async () => {
      if (!doi) return null;
      const ss = await fetchJSONTimeout(`https://api.semanticscholar.org/graph/v1/paper/DOI:${encodeURIComponent(doi)}?fields=openAccessPdf,externalIds`);
      // Verify the returned externalIds.DOI matches
      if (ss?.externalIds?.DOI && !doiMatches(ss.externalIds.DOI)) return null;
      const pdf = ss?.openAccessPdf?.url || null;
      if (!pdf) return null;
      return { source: "Semantic Scholar", pdf_url: pdf, landing_url: ss?.openAccessPdf?.url || null };
    },
    // BASE — DOI field search, verify match
    async () => {
      if (!doi) return null;
      const base = await fetchJSONTimeout(`https://api.base-search.net/cgi-bin/BaseHttpSearchInterface.fcgi?func=PerformSearch&query=dcdoi:${encodeURIComponent(doi)}&format=json`);
      const doc = base?.response?.docs?.[0] || null;
      if (!doc) return null;
      // BASE returns dcdoi as an array or string
      const baseDoi = Array.isArray(doc?.dcdoi) ? doc.dcdoi[0] : doc?.dcdoi;
      if (!doiMatches(baseDoi)) return null;
      const link = Array.isArray(doc?.dclink) ? doc.dclink[0] : doc?.dclink || null;
      if (!link) return null;
      return { source: "BASE", pdf_url: link, landing_url: link };
    },
    // PubMed Central
    async () => {
      if (!pmcid) return null;
      const pmcId = String(pmcid).replace(/^PMC/i, "PMC");
      const pdf = `https://www.ncbi.nlm.nih.gov/pmc/articles/${encodeURIComponent(pmcId)}/pdf/`;
      const landing = `https://www.ncbi.nlm.nih.gov/pmc/articles/${encodeURIComponent(pmcId)}/`;
      return { source: "PubMed Central", pdf_url: pdf, landing_url: landing };
    },
    // arXiv
    async () => {
      if (!arxivId) return null;
      const id = String(arxivId).replace(/^arxiv:/i, "");
      return {
        source: "arXiv",
        pdf_url: `https://arxiv.org/pdf/${encodeURIComponent(id)}`,
        landing_url: `https://arxiv.org/abs/${encodeURIComponent(id)}`
      };
    },
    // Preprint servers from OpenAlex locations
    async () => {
      const locs = Array.isArray(work?.locations) ? work.locations : [];
      if (!locs.length) return null;
      const out = [];
      for (const loc of locs) {
        const name = String(loc?.source?.display_name || "").toLowerCase();
        if (!name) continue;
        if (!preprintNames.some(p => name.includes(p))) continue;
        const pdf = loc?.pdf_url || loc?.url_for_pdf || null;
        const landing = loc?.landing_page_url || loc?.url || null;
        if (pdf || landing) {
          out.push({
            source: `Preprint: ${loc?.source?.display_name || "Preprint server"}`,
            pdf_url: pdf,
            landing_url: landing,
            license: loc?.license || null
          });
        }
      }
      return out.length ? out : null;
    }
  ];

  const settled = await Promise.allSettled(tasks.map(fn => fn().catch(() => null)));
  settled.forEach((res, idx) => {
    if (res.status !== "fulfilled") return;
    const val = res.value;
    if (!val) return;
    if (Array.isArray(val)) {
      val.forEach(v => pushSource(v));
    } else {
      pushSource(val);
    }
  });

  // Deduplicate by URL
  const seen = new Set();
  const unique = [];
  sources.forEach(s => {
    const key = (s.pdf_url || s.landing_url || "").toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    unique.push(s);
  });

  const best = unique.find(s => s.pdf_url) || unique.find(s => s.landing_url) || null;
  const payload = {
    best_pdf_url: best?.pdf_url || null,
    best_landing_url: best?.landing_url || null,
    sources: unique,
    is_oa: !!(best && best.pdf_url)
  };

  if (doi) cacheSet(doi.toLowerCase(), payload);
  if (cacheKey && (!doi || cacheKey !== doi.toLowerCase())) cacheSet(cacheKey, payload);
  res.json(payload);
});

/* ---------------------------
   Author response field (Stage 2D)
----------------------------*/
app.get("/api/paper/:id/author-note", async (req, res) => {
  const paperId = req.params.id;
  const { rows } = await pool.query(
    `SELECT orcid, note, updated_at FROM author_paper_notes WHERE paper_id=$1 ORDER BY updated_at DESC LIMIT 1`,
    [paperId]
  );
  if (!rows[0]) return res.json({ note: null });
  res.json({ note: rows[0].note, orcid: rows[0].orcid, updated_at: rows[0].updated_at });
});

app.post("/api/paper/:id/author-note", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const paperId = req.params.id;
  const note = String(req.body?.note || "").trim();
  if (!note) return res.status(400).json({ error: "note required" });
  if (note.length > 1000) return res.status(400).json({ error: "Note must be 1000 characters or fewer" });

  const isAuthor = await isAuthorOfPaper(sess.orcid, paperId);
  if (!isAuthor) return res.status(403).json({ error: "Only a verified author of this paper can add a note" });

  await pool.query(
    `INSERT INTO author_paper_notes (paper_id, orcid, note)
     VALUES ($1, $2, $3)
     ON CONFLICT (paper_id, orcid) DO UPDATE SET note=EXCLUDED.note, updated_at=now()`,
    [paperId, sess.orcid, note]
  );
  res.json({ ok: true });
});

app.delete("/api/paper/:id/author-note", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const paperId = req.params.id;

  const isAuthor = await isAuthorOfPaper(sess.orcid, paperId);
  if (!isAuthor) return res.status(403).json({ error: "Only a verified author of this paper can remove this note" });

  await pool.query(`DELETE FROM author_paper_notes WHERE paper_id=$1 AND orcid=$2`, [paperId, sess.orcid]);
  res.json({ ok: true });
});

/* ---------------------------
   Field data — World of Crayfish proxy
----------------------------*/
app.get("/api/field-data/woc", async (req, res) => {
  const species = (req.query?.species || "").trim();
  if (!species) return res.status(400).json({ error: "species required" });

  const cacheKey = `woc:${species.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  try {
    const wocHeaders = { "User-Agent": "ScienceEcosystem/1.0 (mailto:info@scienceecosystem.org)" };
    // WoC's own API returns a clean 404 (with a well-formed JSON body) for
    // species it doesn't have — checked directly rather than via
    // fetchJSONTimeout, which throws on any non-2xx and would otherwise
    // turn that clean "not found" into a misleading 502 "unavailable".
    const checkRes = await fetchWithTimeout(
      `https://world.crayfish.ro/services/api/check-engine.php?baseline=${encodeURIComponent(species)}`,
      { headers: wocHeaders }, 12000
    );
    if (checkRes.status === 404) return res.status(404).json({ error: "Species not found in WoC" });
    if (!checkRes.ok) throw new Error(`${checkRes.status} ${checkRes.statusText}`);
    const data = await checkRes.json();
    if (!data?.baseline?.total_records) return res.status(404).json({ error: "Species not found in WoC" });

    const b = data.baseline;
    const slug = species.replace(/ /g, "_");
    const sebBase = `https://world.crayfish.ro/processed/checkover/1.0/${slug}`;

    // Fetch SEB narrative and EOO geojson in parallel (EOO is only ~756 bytes)
    const [narrativeData, eooGeoJSON] = await Promise.allSettled([
      fetchJSONTimeout(`${sebBase}/narratives/${slug}_narrative.json`, { headers: wocHeaders }, 8000),
      fetchJSONTimeout(`${sebBase}/maps/${slug}_EOO.geojson`, { headers: wocHeaders }, 8000),
    ]);

    const fullNarrative = narrativeData.status === "fulfilled" ? narrativeData.value?.narrative || "" : "";
    const eooGeo = eooGeoJSON.status === "fulfilled" ? eooGeoJSON.value : null;

    const topCountries = Object.entries(b.countries || {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([name, count]) => ({ name, count }));

    const native    = b.population_status?.["indigenous"]      || 0;
    const nonNative = b.population_status?.["non-indigenous"]  || 0;
    const total     = native + nonNative || 1;
    const nativePct = Math.round(native / total * 100);
    const yearFrom  = b.year_range?.[0] || "?";
    const yearTo    = b.year_range?.[1] || "?";
    const highAcc   = b.accuracy?.high  || 0;
    const totalAcc  = (b.accuracy?.high || 0) + (b.accuracy?.low || 0) || 1;
    const highPct   = Math.round(highAcc / totalAcc * 100);
    const countriesCount = Object.keys(b.countries || {}).length;

    const payload = {
      species:           b.species,
      total_records:     b.total_records,
      total_hexagons:    b.total_hexagons,
      countries_count:   countriesCount,
      top_countries:     topCountries,
      year_range:        b.year_range,
      population_status: b.population_status || {},
      accuracy:          b.accuracy || {},
      density:           b.density || {},
      // SEB full narrative (markdown) — preferred over template
      geo_narrative:     fullNarrative || "",
      // EOO GeoJSON for Leaflet map (native range polygon)
      eoo_geojson:       eooGeo || null,
      // Links
      citation:          data.meta?.citation || "World of Crayfish® database",
      woc_url:           `https://world.crayfish.ro/species/${encodeURIComponent(species.replace(/ /g, "-"))}`,
      seb_url:           `${sebBase}/narratives/${slug}_canonical.md`,
    };
    // Cache 24 hours — field data doesn't change frequently
    OA_CACHE.set(cacheKey, { value: payload, expiresAt: Date.now() + 24 * 60 * 60 * 1000 });
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/woc failed:", err.message);
    res.status(502).json({ error: "World of Crayfish unavailable" });
  }
});

/* ---------------------------
   Field data — iNaturalist proxy
----------------------------*/
app.get("/api/field-data/inat", async (req, res) => {
  const species = (req.query?.species || "").trim();
  if (!species) return res.status(400).json({ error: "species required" });

  const cacheKey = `inat:${species.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  const headers = { "User-Agent": "ScienceEcosystem/1.0 (mailto:info@scienceecosystem.org)" };

  try {
    // 1. Resolve taxon
    const taxaData = await fetchJSONTimeout(
      `https://api.inaturalist.org/v1/taxa?q=${encodeURIComponent(species)}&rank=species&per_page=1`,
      { headers }, 8000
    );
    const taxon = taxaData?.results?.[0];
    if (!taxon?.id) return res.status(404).json({ error: "Species not found on iNaturalist" });

    const taxonId = taxon.id;

    // 2. Parallel: research-grade count, observer count, year histogram
    const [obsData, observerData, histData] = await Promise.all([
      fetchJSONTimeout(
        `https://api.inaturalist.org/v1/observations?taxon_id=${taxonId}&quality_grade=research&per_page=0&verifiable=true`,
        { headers }, 8000
      ),
      fetchJSONTimeout(
        `https://api.inaturalist.org/v1/observations/observers?taxon_id=${taxonId}&quality_grade=research&per_page=1`,
        { headers }, 8000
      ),
      fetchJSONTimeout(
        `https://api.inaturalist.org/v1/observations/histogram?taxon_id=${taxonId}&quality_grade=research&date_field=observed_on&interval=year`,
        { headers }, 8000
      ),
    ]);

    // Build year trend — last 10 years, skip current partial year
    const currentYear = new Date().getUTCFullYear();
    const histRaw = histData?.results?.year || {};
    const yearTrend = Object.entries(histRaw)
      .map(([dateStr, count]) => ({ year: parseInt(dateStr.slice(0, 4), 10), count }))
      .filter(r => r.year >= currentYear - 10 && r.year < currentYear)
      .sort((a, b) => a.year - b.year);

    // Photo — only include if CC-licensed
    const photo = taxon.default_photo;
    const ccLicenses = ["cc-by", "cc-by-nc", "cc-by-sa", "cc-by-nc-sa", "cc0", "cc-by-nd", "cc-by-nc-nd"];
    const photoData = (photo && photo.license_code && ccLicenses.includes(photo.license_code))
      ? { url: photo.medium_url, attribution: photo.attribution, license: photo.license_code }
      : null;

    const payload = {
      taxon_id:           taxonId,
      species:            taxon.name,
      total_observations: taxon.observations_count || 0,
      research_grade:     obsData?.total_results || 0,
      observers_count:    observerData?.total_results || 0,
      year_trend:         yearTrend,
      photo:              photoData,
      inat_url:           `https://www.inaturalist.org/taxa/${taxonId}`,
    };

    // Cache 24 hours
    OA_CACHE.set(cacheKey, { value: payload, expiresAt: Date.now() + 24 * 60 * 60 * 1000 });
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/inat failed:", err.message);
    res.status(502).json({ error: "iNaturalist unavailable" });
  }
});

/* ---------------------------
   Field data — GBIF proxy
----------------------------*/
app.get("/api/field-data/gbif", async (req, res) => {
  const species = (req.query?.species || "").trim();
  if (!species) return res.status(400).json({ error: "species required" });

  const cacheKey = `gbif:${species.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  const headers = { "User-Agent": "ScienceEcosystem/1.0 (mailto:info@scienceecosystem.org)" };

  try {
    // 1. Resolve species name → GBIF taxon key
    const match = await fetchJSONTimeout(
      `https://api.gbif.org/v1/species/match?name=${encodeURIComponent(species)}&strict=false`,
      { headers }, 8000
    );
    const taxonKey = match?.usageKey;
    if (!taxonKey || (match.confidence || 0) < 80) {
      return res.status(404).json({ error: "Species not found in GBIF" });
    }

    // 2. Occurrence stats with country + year facets in one call
    const occ = await fetchJSONTimeout(
      `https://api.gbif.org/v1/occurrence/search?taxonKey=${taxonKey}`
      + `&limit=0&facet=country&facet=year&facetLimit=200&facetMincount=1`,
      { headers }, 10000
    );

    const totalOccurrences = occ?.count || 0;
    if (!totalOccurrences) return res.status(404).json({ error: "No occurrences in GBIF" });

    // Countries: decode ISO codes → names, take top 10 by count
    const isoNames = {
      ES:"Spain", FR:"France", NL:"Netherlands", US:"United States", CH:"Switzerland",
      IT:"Italy", DE:"Germany", PT:"Portugal", GB:"United Kingdom", BE:"Belgium",
      JP:"Japan", CN:"China", AU:"Australia", NZ:"New Zealand", ZA:"South Africa",
      BR:"Brazil", MX:"Mexico", CA:"Canada", AR:"Argentina", KR:"South Korea",
      TR:"Turkey", IL:"Israel", TW:"Taiwan", RU:"Russia", PL:"Poland",
      CZ:"Czech Republic", AT:"Austria", SE:"Sweden", HU:"Hungary", GR:"Greece",
    };
    const countryFacet = occ?.facets?.find(f => f.field === "COUNTRY");
    const topCountries = (countryFacet?.counts || [])
      .slice(0, 10)
      .map(c => ({ code: c.name, name: isoNames[c.name] || c.name, count: c.count }));
    const countriesCount = (countryFacet?.counts || []).length;

    // Year trend: last 15 complete years
    const currentYear = new Date().getUTCFullYear();
    const yearFacet = occ?.facets?.find(f => f.field === "YEAR");
    const yearTrend = (yearFacet?.counts || [])
      .map(c => ({ year: parseInt(c.name, 10), count: c.count }))
      .filter(r => !isNaN(r.year) && r.year >= currentYear - 14 && r.year < currentYear)
      .sort((a, b) => a.year - b.year);

    // 3. Vernacular names (top 3 in English)
    const vernResp = await fetchJSONTimeout(
      `https://api.gbif.org/v1/species/${taxonKey}/vernacularNames?limit=20`,
      { headers }, 6000
    ).catch(() => null);
    const vernacular = (vernResp?.results || [])
      .filter(r => r.language === "eng" || r.language === "en")
      .slice(0, 3)
      .map(r => r.vernacularName);

    const payload = {
      taxon_key:          taxonKey,
      scientific_name:    match.scientificName || species,
      total_occurrences:  totalOccurrences,
      countries_count:    countriesCount,
      top_countries:      topCountries,
      year_trend:         yearTrend,
      vernacular_names:   vernacular,
      // Map tile URL pattern for Leaflet — client substitutes {z}/{x}/{y}
      map_tile_url:       `https://api.gbif.org/v2/map/occurrence/density/{z}/{x}/{y}@1x.png?taxonKey=${taxonKey}&style=classic.point`,
      gbif_url:           `https://www.gbif.org/species/${taxonKey}`,
    };

    // Cache 24 hours
    OA_CACHE.set(cacheKey, { value: payload, expiresAt: Date.now() + 24 * 60 * 60 * 1000 });
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/gbif failed:", err.message);
    res.status(502).json({ error: "GBIF unavailable" });
  }
});

/* ---------------------------
   Field data — Catalogue of Life proxy
----------------------------*/
app.get("/api/field-data/col", async (req, res) => {
  const species = (req.query?.species || "").trim();
  if (!species) return res.status(400).json({ error: "species required" });

  const cacheKey = `col:${species.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  const headers = { "User-Agent": "ScienceEcosystem/1.0 (mailto:info@scienceecosystem.org)" };

  try {
    const data = await fetchJSONTimeout(
      `https://api.catalogueoflife.org/dataset/3LR/nameusage/search?q=${encodeURIComponent(species)}&rank=species&limit=5`,
      { headers }, 8000
    );
    const results = Array.isArray(data?.result) ? data.result : [];
    const match = results.find(r => {
      const name = r?.usage?.name?.scientificName || "";
      return name.toLowerCase() === species.toLowerCase();
    });
    if (!match) return res.status(404).json({ error: "Species not found in Catalogue of Life" });

    const usage = match.usage;
    const wantedRanks = ["kingdom", "phylum", "subphylum", "class", "order", "family", "genus"];
    const classification = (match.classification || [])
      .filter(c => wantedRanks.includes(c.rank))
      .map(c => ({ name: c.name, rank: c.rank, authorship: c.authorship || "" }));

    const payload = {
      scientific_name: usage.name.scientificName,
      authorship:      usage.name.authorship || "",
      status:          usage.status,
      classification,
      col_url:         `https://www.catalogueoflife.org/data/taxon/${usage.id}`,
    };

    OA_CACHE.set(cacheKey, { value: payload, expiresAt: Date.now() + 24 * 60 * 60 * 1000 });
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/col failed:", err.message);
    res.status(502).json({ error: "Catalogue of Life unavailable" });
  }
});

/* ---------------------------
   Field data — WoRMS (World Register of Marine Species) proxy
   Taxonomy/validity register, not an occurrence-stats source — same role
   as Catalogue of Life above, but the authority specifically for marine
   and aquatic taxa (crustaceans, fish, etc).
----------------------------*/
app.get("/api/field-data/worms", async (req, res) => {
  const species = (req.query?.species || "").trim();
  if (!species) return res.status(400).json({ error: "species required" });

  const cacheKey = `worms:${species.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  try {
    const results = await fetchJSONTimeout(
      `https://www.marinespecies.org/rest/AphiaRecordsByName/${encodeURIComponent(species)}?like=false&marine_only=false`,
      {}, 8000
    ).catch(() => null);
    const records = Array.isArray(results) ? results : [];
    if (!records.length) return res.status(404).json({ error: "Species not found in WoRMS" });

    const match = records.find(r => r.status === "accepted") || records[0];

    const wantedRanks = ["kingdom", "phylum", "class", "order", "family", "genus"];
    const classification = wantedRanks
      .filter(rank => match[rank])
      .map(rank => ({ name: match[rank], rank }));

    const payload = {
      aphia_id:         match.AphiaID,
      scientific_name:  match.scientificname,
      authority:        match.authority || "",
      status:           match.status,
      classification,
      is_marine:        match.isMarine === 1,
      is_brackish:      match.isBrackish === 1,
      is_freshwater:    match.isFreshwater === 1,
      is_terrestrial:   match.isTerrestrial === 1,
      worms_url:        match.url,
    };

    OA_CACHE.set(cacheKey, { value: payload, expiresAt: Date.now() + 24 * 60 * 60 * 1000 });
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/worms failed:", err.message);
    res.status(502).json({ error: "WoRMS unavailable" });
  }
});

const BINOMIAL_RE = /^[A-Z][a-z]+ [a-z]+/;

// Resolves a topic display name to a scientific binomial name when it isn't
// one already — e.g. "Tūī" (the Māori/common name for a NZ bird) →
// "Prosthemadera novaeseelandiae". Without this, a topic page titled with a
// common name never triggers any of the species-gated Field Data panels
// (GBIF, iNaturalist, eBird, IUCN, Xeno-canto, WoRMS, OBIS all require a
// binomial-shaped name) even though the species itself is fully documented
// in all of those sources under its scientific name.
//
// GBIF's /species/search?q= indexes vernacular names, but it's a loose
// full-text search, not a precise vernacular-name match — live-tested
// "Sociology" and it returned real (wrong) species as top hits (e.g.
// "Bracon frankjoycei", matched on some unrelated text field). So the top
// candidate's OWN vernacular-names list is fetched and checked to confirm
// the query term is actually a real common name for it before trusting the
// match — same "verify, don't just trust the top full-text hit" pattern as
// the earlier PDB and Wikidata fixes.
// Wikidata item for an English Wikipedia title — an exact lookup, no search.
// Topic pages are titled by their Wikipedia article, so this is the right
// entity by construction (wbsearchentities is fuzzy, and Wikimedia answers
// it with "cirrussearch-too-busy-error" for clients without a descriptive
// User-Agent — that took the Wikidata panel down for every topic).
const WIKIMEDIA_UA = "ScienceEcosystem/1.0 (https://scienceecosystem.org; info@scienceecosystem.org)";
async function wikidataEntityForEnwikiTitle(title) {
  const key = `wd-enwiki:${title.toLowerCase()}`;
  const hit = cacheGet(key);
  if (hit !== undefined && hit !== null) return hit.entity;
  const data = await fetchJSONTimeout(
    `https://www.wikidata.org/w/api.php?action=wbgetentities&sites=enwiki&titles=${encodeURIComponent(title)}`
      + `&props=claims|descriptions|labels&languages=en&redirects=yes&normalize=1&format=json`,
    { headers: { "User-Agent": WIKIMEDIA_UA } }, 8000
  );
  const entity = Object.values(data?.entities || {}).find(e => e && e.id && !("missing" in e)) || null;
  cacheSet(key, { entity });
  return entity;
}

app.get("/api/field-data/resolve-species", async (req, res) => {
  const name = (req.query?.name || "").trim();
  if (!name) return res.status(400).json({ error: "name required" });

  const cacheKey = `resolve-species:${name.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  try {
    // A binomial SHAPE isn't proof of a binomial NAME — plenty of English
    // common names accidentally fit "Capitalized word + lowercase word"
    // too (live-tested and reproduced: "Climbing galaxias", the vernacular
    // name for Galaxias brevipinnis, matched this regex and skipped
    // verification entirely, so every species panel queried GBIF/
    // iNaturalist/eBird/etc. with the common name instead of the real
    // scientific one and got 404s across the board). Verify via GBIF's
    // own species/match (a strict, exact scientific-name matcher — not the
    // fuzzy vernacular-name search below) before trusting the shape alone.
    if (BINOMIAL_RE.test(name)) {
      const matchData = await fetchJSONTimeout(
        `https://api.gbif.org/v1/species/match?name=${encodeURIComponent(name)}&strict=true`, {}, 8000
      ).catch(() => null);
      if (matchData?.matchType && matchData.matchType !== "NONE" && matchData.rank === "SPECIES") {
        const payload = { scientific_name: name };
        cacheSet(cacheKey, payload);
        return res.json(payload);
      }
      // Not real after all — fall through to the vernacular-name search.
    }

    const searchData = await fetchJSONTimeout(
      `https://api.gbif.org/v1/species/search?q=${encodeURIComponent(name)}&rank=SPECIES&limit=3`,
      {}, 8000
    );
    const candidates = searchData?.results || [];

    for (const c of candidates.slice(0, 3)) {
      if (!c?.key || !c?.scientificName) continue;
      const vernRes = await fetchJSONTimeout(
        `https://api.gbif.org/v1/species/${c.key}/vernacularNames?limit=100`, {}, 8000
      ).catch(() => null);
      const vernNames = (vernRes?.results || []).map(v => (v.vernacularName || "").toLowerCase());
      if (!vernNames.includes(name.toLowerCase())) continue;

      const scientificName = (c.scientificName.match(BINOMIAL_RE) || [])[0];
      if (!scientificName) continue;

      const payload = { scientific_name: scientificName };
      cacheSet(cacheKey, payload);
      return res.json(payload);
    }

    // Common names GBIF's vernacular list doesn't confirm (e.g. "Lion" —
    // its search ranks other taxa first): the page's Wikipedia article's
    // Wikidata item carries the taxon name (P225); accept it only if GBIF
    // confirms it as a species.
    const wdEntity = await wikidataEntityForEnwikiTitle(name).catch(() => null);
    const taxon = wdEntity?.claims?.P225?.[0]?.mainsnak?.datavalue?.value;
    if (typeof taxon === "string" && BINOMIAL_RE.test(taxon)) {
      const m = await fetchJSONTimeout(
        `https://api.gbif.org/v1/species/match?name=${encodeURIComponent(taxon)}&strict=true`, {}, 8000
      ).catch(() => null);
      if (m?.matchType && m.matchType !== "NONE" && m.rank === "SPECIES") {
        const payload = { scientific_name: (taxon.match(BINOMIAL_RE) || [])[0] };
        cacheSet(cacheKey, payload);
        return res.json(payload);
      }
    }

    return res.status(404).json({ error: "No verified species match" });
  } catch (err) {
    console.error("GET /api/field-data/resolve-species failed:", err.message);
    res.status(502).json({ error: "GBIF unavailable" });
  }
});

/* ---------------------------
   Field data — OBIS (Ocean Biodiversity Information System) proxy
   Marine occurrence stats — same role as GBIF above, but marine-specific
   (and OBIS's checklist endpoint conveniently embeds an IUCN conservation
   category for free, ahead of the dedicated IUCN integration).
----------------------------*/
app.get("/api/field-data/obis", async (req, res) => {
  const species = (req.query?.species || "").trim();
  if (!species) return res.status(400).json({ error: "species required" });

  const cacheKey = `obis:${species.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  try {
    const checklist = await fetchJSONTimeout(
      `https://api.obis.org/v3/checklist?scientificname=${encodeURIComponent(species)}`,
      {}, 8000
    );
    const entry = (checklist?.results || [])[0];
    const totalRecords = entry?.records || 0;
    if (!entry || !totalRecords) return res.status(404).json({ error: "No occurrences in OBIS" });

    // Year trend: last 15 complete years (same shape as GBIF's year_trend)
    const years = await fetchJSONTimeout(
      `https://api.obis.org/v3/statistics/years?scientificname=${encodeURIComponent(species)}`,
      {}, 8000
    ).catch(() => []);
    const currentYear = new Date().getUTCFullYear();
    const yearTrend = (Array.isArray(years) ? years : [])
      .filter(r => r.year >= currentYear - 14 && r.year < currentYear)
      .map(r => ({ year: r.year, count: r.records }))
      .sort((a, b) => a.year - b.year);

    const payload = {
      taxon_id:        entry.taxonID,
      scientific_name:  entry.scientificName || species,
      total_records:    totalRecords,
      iucn_category:    entry.category || null,
      year_trend:       yearTrend,
      obis_url:         `https://obis.org/taxon/${entry.taxonID}`,
    };

    OA_CACHE.set(cacheKey, { value: payload, expiresAt: Date.now() + 24 * 60 * 60 * 1000 });
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/obis failed:", err.message);
    res.status(502).json({ error: "OBIS unavailable" });
  }
});

/* ---------------------------
   Tier 3 field data — beyond species pages. No reliable OpenAlex concept
   ancestor data exists to gate these by field (the legacy Concepts API's
   `ancestors` array is empty for essentially every concept tested, e.g.
   "Aspirin", "Hemoglobin", "Exoplanet" all return ancestors: []). Instead
   each endpoint is queried unconditionally per topic page and relies on
   its own precision to stay silent on irrelevant topics: ChEMBL and the
   Exoplanet Archive use exact-match lookups (a random topic name won't
   coincidentally equal a real compound's pref_name or a real planet's
   pl_name), PDB verifies the topic name actually appears in the matched
   structure's title (its full-text search alone false-positived on
   "Sociology" → an unrelated cryo-EM structure), and PANGAEA applies a
   minimum relevance-score floor calibrated against a known false-positive
   ("Sociology" topped out at score ~28) vs a true positive ("coral reef
   bleaching" scored ~78).
----------------------------*/

app.get("/api/field-data/chembl", async (req, res) => {
  const name = (req.query?.name || "").trim();
  if (!name) return res.status(400).json({ error: "name required" });

  const cacheKey = `chembl:${name.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  try {
    const data = await fetchJSONTimeout(
      `https://www.ebi.ac.uk/chembl/api/data/molecule.json?pref_name__iexact=${encodeURIComponent(name)}&limit=1`,
      {}, 8000
    );
    const mol = (data?.molecules || [])[0];
    if (!mol) return res.status(404).json({ error: "No ChEMBL molecule" });

    const props = mol.molecule_properties || {};
    const struct = mol.molecule_structures || {};
    const payload = {
      chembl_id:      mol.molecule_chembl_id,
      pref_name:      mol.pref_name || name,
      max_phase:      mol.max_phase != null ? mol.max_phase : null,
      first_approval: mol.first_approval || null,
      molecular_formula: props.full_molformula || null,
      molecular_weight:  props.full_mwt || null,
      smiles:         struct.canonical_smiles || null,
      chembl_url:     `https://www.ebi.ac.uk/chembl/explore/compound/${mol.molecule_chembl_id}`,
    };

    cacheSet(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/chembl failed:", err.message);
    res.status(502).json({ error: "ChEMBL unavailable" });
  }
});

app.get("/api/field-data/pdb", async (req, res) => {
  const name = (req.query?.name || "").trim();
  if (!name) return res.status(400).json({ error: "name required" });

  const cacheKey = `pdb:${name.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  try {
    const searchRes = await fetchJSONTimeout("https://search.rcsb.org/rcsbsearch/v2/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: { type: "terminal", service: "full_text", parameters: { value: name } },
        return_type: "entry",
        request_options: { paginate: { start: 0, rows: 1 } },
      }),
    }, 8000).catch(() => null); // RCSB returns a plain empty response (not JSON) on zero hits

    const top = searchRes?.result_set?.[0];
    if (!top?.identifier) return res.status(404).json({ error: "No PDB match" });

    const entry = await fetchJSONTimeout(
      `https://data.rcsb.org/rest/v1/core/entry/${encodeURIComponent(top.identifier)}`, {}, 8000
    );
    const title = entry?.struct?.title || "";
    // Full-text search matches on any metadata field (authors, citations…),
    // not just the structure's actual subject — verify the topic name is
    // actually part of the title before trusting the match.
    if (!title.toLowerCase().includes(name.toLowerCase())) {
      return res.status(404).json({ error: "No confident PDB match" });
    }

    const payload = {
      pdb_id:       top.identifier,
      title,
      method:       entry?.exptl?.[0]?.method || null,
      resolution:   (entry?.rcsb_entry_info?.resolution_combined || [])[0] || null,
      release_date: entry?.rcsb_accession_info?.initial_release_date || null,
      total_count:  searchRes?.total_count || 1,
      pdb_url:      `https://www.rcsb.org/structure/${top.identifier}`,
    };

    cacheSet(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/pdb failed:", err.message);
    res.status(502).json({ error: "PDB unavailable" });
  }
});

app.get("/api/field-data/exoplanet", async (req, res) => {
  const name = (req.query?.name || "").trim();
  if (!name) return res.status(400).json({ error: "name required" });

  const cacheKey = `exoplanet:${name.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  try {
    // pscomppars = one composite "best" parameter row per planet, vs the
    // raw `ps` table which has one row per publication (many duplicates).
    const escaped = name.replace(/'/g, "''");
    const query = `select pl_name,hostname,disc_year,discoverymethod,pl_orbper,pl_rade,pl_masse,pl_eqt,sy_dist from pscomppars where pl_name='${escaped}'`;
    const url = `https://exoplanetarchive.ipac.caltech.edu/TAP/sync?query=${encodeURIComponent(query)}&format=json`;
    const rows = await fetchJSONTimeout(url, {}, 8000);
    const planet = (Array.isArray(rows) ? rows : [])[0];
    if (!planet) return res.status(404).json({ error: "No exoplanet match" });

    const payload = {
      pl_name:         planet.pl_name,
      hostname:        planet.hostname,
      disc_year:       planet.disc_year,
      discoverymethod: planet.discoverymethod,
      orbital_period_days: planet.pl_orbper,
      radius_earth:    planet.pl_rade,
      mass_earth:      planet.pl_masse,
      eq_temp_k:       planet.pl_eqt,
      distance_pc:     planet.sy_dist,
      exoplanet_url:   `https://exoplanetarchive.ipac.caltech.edu/overview/${encodeURIComponent(planet.pl_name)}`,
    };

    cacheSet(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/exoplanet failed:", err.message);
    res.status(502).json({ error: "Exoplanet Archive unavailable" });
  }
});

app.get("/api/field-data/pangaea", async (req, res) => {
  const name = (req.query?.name || "").trim();
  if (!name) return res.status(400).json({ error: "name required" });

  const cacheKey = `pangaea:${name.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  try {
    const data = await fetchJSONTimeout(
      `https://www.pangaea.de/advanced/search.php?count=5&q=${encodeURIComponent(name)}`,
      {}, 8000
    );
    // Score floor calibrated live: an unrelated topic ("Sociology") topped
    // out around 28, a genuinely relevant one ("coral reef bleaching")
    // scored 76-79 — full-text search alone isn't a reliable enough gate.
    const SCORE_FLOOR = 45;
    const results = (data?.results || []).filter(r => (r.score || 0) >= SCORE_FLOOR);
    if (!results.length) return res.status(404).json({ error: "No confident PANGAEA match" });

    const datasets = results.slice(0, 5).map(r => {
      // Pull just the <div class="citation">...</div> — the rest of the
      // markup (Size/Score table, dataset ID footer) isn't part of the
      // actual citation and was leaking into the text when the whole
      // block was tag-stripped instead.
      const html = String(r.html || "");
      const citationMatch = html.match(/<div class="citation">([\s\S]*?)<\/div>/);
      const citation = (citationMatch ? citationMatch[1] : html)
        .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      const doi = String(r.URI || "").replace(/^doi:/i, "");
      return { citation, doi, url: doi ? `https://doi.org/${doi}` : null, score: r.score };
    });

    const payload = {
      total_count: datasets.length,
      datasets,
      pangaea_url: `https://www.pangaea.de/advanced/search.php?q=${encodeURIComponent(name)}`,
    };

    cacheSet(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/pangaea failed:", err.message);
    res.status(502).json({ error: "PANGAEA unavailable" });
  }
});

/* ---------------------------
   Tier 2 field data — needs a free registered API key/token.
----------------------------*/

app.get("/api/field-data/iucn", async (req, res) => {
  const species = (req.query?.species || "").trim();
  if (!species) return res.status(400).json({ error: "species required" });
  const token = process.env.IUCN_API_TOKEN || "";
  if (!token) return res.status(404).json({ error: "IUCN not configured" });

  const cacheKey = `iucn:${species.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  const parts = species.trim().split(/\s+/);
  if (parts.length < 2) return res.status(404).json({ error: "Not a binomial name" });
  const [genusName, ...rest] = parts;
  const speciesName = rest.join(" ");

  try {
    const url = `https://api.iucnredlist.org/api/v4/taxa/scientific_name?genus_name=${encodeURIComponent(genusName)}&species_name=${encodeURIComponent(speciesName)}`;
    const apiRes = await fetchWithTimeout(url, { headers: { "Authorization": token, "Accept": "application/json" } }, 8000);
    if (apiRes.status === 404) return res.status(404).json({ error: "Not in IUCN Red List" });
    if (!apiRes.ok) throw new Error(`${apiRes.status} ${apiRes.statusText}`);
    const data = await apiRes.json();

    // `assessments` is a sibling of `taxon` in the response, not nested
    // inside it. `latest: true` is scoped per-region (e.g. a species can be
    // Regionally Extinct in one area and Vulnerable globally, both flagged
    // "latest") — scope code "1" is IUCN's code for the global assessment,
    // the one worth showing as this species' headline conservation status.
    const assessments = data?.assessments || [];
    const globalLatest = assessments.find(a => a.latest && (a.scopes || []).some(s => s.code === "1"));
    if (!globalLatest) return res.status(404).json({ error: "No global IUCN assessment" });

    const payload = {
      category_code:   globalLatest.red_list_category_code,
      year_published:  globalLatest.year_published,
      assessment_url:  globalLatest.url,
    };

    cacheSet(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/iucn failed:", err.message);
    res.status(502).json({ error: "IUCN Red List unavailable" });
  }
});

app.get("/api/field-data/ebird", async (req, res) => {
  const species = (req.query?.species || "").trim();
  if (!species) return res.status(400).json({ error: "species required" });
  const key = process.env.EBIRD_API_KEY || "";
  if (!key) return res.status(404).json({ error: "eBird not configured" });

  const cacheKey = `ebird:${species.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  try {
    // eBird's data is fundamentally region/checklist-based — there's no
    // global occurrence-count endpoint like GBIF/OBIS have. This confirms
    // the species is in eBird's taxonomy (i.e. it's a bird) and surfaces
    // its common name + family, same role as the Catalogue of Life /
    // WoRMS taxonomy panels rather than an occurrence-stats one.
    const data = await fetchJSONTimeout(
      `https://api.ebird.org/v2/ref/taxonomy/ebird?species=${encodeURIComponent(species)}&fmt=json`,
      { headers: { "X-eBirdApiToken": key } }, 8000
    );
    const entry = (Array.isArray(data) ? data : [])[0];
    if (!entry?.speciesCode) return res.status(404).json({ error: "No eBird taxonomy match" });

    const payload = {
      species_code:     entry.speciesCode,
      com_name:         entry.comName,
      sci_name:         entry.sciName,
      order_name:       entry.order || null,
      family_com_name:  entry.familyComName || null,
      family_sci_name:  entry.familySciName || null,
      ebird_url:        `https://ebird.org/species/${entry.speciesCode}`,
    };

    cacheSet(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/ebird failed:", err.message);
    res.status(502).json({ error: "eBird unavailable" });
  }
});

app.get("/api/field-data/xenocanto", async (req, res) => {
  const species = (req.query?.species || "").trim();
  if (!species) return res.status(400).json({ error: "species required" });
  const key = process.env.XENO_CANTO_API_KEY || "";
  if (!key) return res.status(404).json({ error: "Xeno-canto not configured" });

  const cacheKey = `xenocanto:${species.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  try {
    const query = `sp:"${species}"`;
    const data = await fetchJSONTimeout(
      `https://xeno-canto.org/api/3/recordings?query=${encodeURIComponent(query)}&per_page=5&key=${encodeURIComponent(key)}`,
      {}, 8000
    );
    const total = parseInt(data?.numRecordings || "0", 10);
    if (!total) return res.status(404).json({ error: "No Xeno-canto recordings" });

    // Restricted/vulnerable species have loc/file/file-name redacted (see
    // API's `_meta.redacted_fields`) — skip those rather than showing a
    // broken audio player with no file to play.
    const recordings = (data?.recordings || [])
      .filter(r => r.file)
      .slice(0, 5)
      .map(r => ({
        id:       r.id,
        rec:      r.rec || null,
        cnt:      r.cnt || null,
        loc:      r.loc || null,
        type:     r.type || null,
        quality:  r.q || null,
        length:   r.length || null,
        date:     r.date || null,
        file_url: r.file,
        sono_url: r.sono?.small || null,
        page_url: r.url ? (r.url.startsWith("http") ? r.url : `https:${r.url}`) : null,
      }));
    if (!recordings.length) return res.status(404).json({ error: "No playable Xeno-canto recordings" });

    const payload = {
      total_recordings: total,
      recordings,
      xenocanto_url: `https://xeno-canto.org/species/${encodeURIComponent(species.replace(" ", "-"))}`,
    };

    cacheSet(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/xenocanto failed:", err.message);
    res.status(502).json({ error: "Xeno-canto unavailable" });
  }
});

// Common element names → symbols, so a topic page named "Silicon" or "Gold"
// can be resolved to the formula Materials Project's search actually
// requires (its formula parser rejects plain-English names outright — see
// notes.txt for the live false-positive/negative check that confirmed this
// fails closed safely rather than fuzzy-matching).
const ELEMENT_SYMBOLS = {
  hydrogen:"H", helium:"He", lithium:"Li", beryllium:"Be", boron:"B", carbon:"C", nitrogen:"N",
  oxygen:"O", fluorine:"F", neon:"Ne", sodium:"Na", magnesium:"Mg", aluminium:"Al", aluminum:"Al",
  silicon:"Si", phosphorus:"P", sulfur:"S", sulphur:"S", chlorine:"Cl", argon:"Ar", potassium:"K",
  calcium:"Ca", scandium:"Sc", titanium:"Ti", vanadium:"V", chromium:"Cr", manganese:"Mn", iron:"Fe",
  cobalt:"Co", nickel:"Ni", copper:"Cu", zinc:"Zn", gallium:"Ga", germanium:"Ge", arsenic:"As",
  selenium:"Se", bromine:"Br", krypton:"Kr", rubidium:"Rb", strontium:"Sr", yttrium:"Y",
  zirconium:"Zr", niobium:"Nb", molybdenum:"Mo", technetium:"Tc", ruthenium:"Ru", rhodium:"Rh",
  palladium:"Pd", silver:"Ag", cadmium:"Cd", indium:"In", tin:"Sn", antimony:"Sb", tellurium:"Te",
  iodine:"I", xenon:"Xe", caesium:"Cs", cesium:"Cs", barium:"Ba", lanthanum:"La", cerium:"Ce",
  praseodymium:"Pr", neodymium:"Nd", promethium:"Pm", samarium:"Sm", europium:"Eu", gadolinium:"Gd",
  terbium:"Tb", dysprosium:"Dy", holmium:"Ho", erbium:"Er", thulium:"Tm", ytterbium:"Yb",
  lutetium:"Lu", hafnium:"Hf", tantalum:"Ta", tungsten:"W", rhenium:"Re", osmium:"Os", iridium:"Ir",
  platinum:"Pt", gold:"Au", mercury:"Hg", thallium:"Tl", lead:"Pb", bismuth:"Bi", polonium:"Po",
  astatine:"At", radon:"Rn", francium:"Fr", radium:"Ra", actinium:"Ac", thorium:"Th",
  protactinium:"Pa", uranium:"U", neptunium:"Np", plutonium:"Pu",
};

app.get("/api/field-data/materials", async (req, res) => {
  const name = (req.query?.name || "").trim();
  if (!name) return res.status(400).json({ error: "name required" });
  const key = process.env.MATERIALS_PROJECT_API_KEY || "";
  if (!key) return res.status(404).json({ error: "Materials Project not configured" });

  const cacheKey = `materials:${name.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  const formula = ELEMENT_SYMBOLS[name.toLowerCase()] || name;

  try {
    const fields = "material_id,formula_pretty,symmetry,density,band_gap,is_stable,energy_above_hull,nsites,structure";
    const url = `https://api.materialsproject.org/materials/summary/?formula=${encodeURIComponent(formula)}&is_stable=true&_fields=${fields}`;
    const apiRes = await fetchWithTimeout(url, { headers: { "X-API-KEY": key, "Accept": "application/json" } }, 8000);
    // Materials Project returns 400 for anything that isn't valid chemical
    // formula syntax (confirmed live: both a random word and the plain-
    // English element name itself get rejected this way) — treat that the
    // same as "no match" rather than an upstream failure.
    if (apiRes.status === 400) return res.status(404).json({ error: "Not a resolvable formula" });
    if (!apiRes.ok) throw new Error(`${apiRes.status} ${apiRes.statusText}`);
    const data = await apiRes.json();
    const mat = (data?.data || [])[0];
    if (!mat?.material_id) return res.status(404).json({ error: "No stable Materials Project entry" });

    // Reduced to just what the 3D viewer needs (lattice vectors + atom
    // positions) rather than passing through pymatgen's full Structure
    // object, which also carries internal bookkeeping fields (@module,
    // @class, per-site "properties", etc.) the frontend has no use for.
    const structure = mat.structure ? {
      lattice: mat.structure.lattice?.matrix || null,
      sites: (mat.structure.sites || []).map(s => ({
        element: s.species?.[0]?.element || s.label || "?",
        xyz: s.xyz,
      })),
    } : null;

    const payload = {
      material_id:        mat.material_id,
      formula:             mat.formula_pretty,
      crystal_system:      mat.symmetry?.crystal_system || null,
      space_group:         mat.symmetry?.symbol || null,
      density:              mat.density != null ? Number(mat.density.toFixed(2)) : null,
      band_gap_ev:          mat.band_gap != null ? mat.band_gap : null,
      structure,
      materials_project_url: `https://materialsproject.org/materials/${mat.material_id}`,
    };

    cacheSet(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/materials failed:", err.message);
    res.status(502).json({ error: "Materials Project unavailable" });
  }
});

/* ---------------------------
   Round 2 field data — UniProt, Wikidata, USGS earthquakes, World Bank.
   All no-auth. Live false-positive tested the same way as the round 1
   Tier 3 sources (see notes.txt) before writing any of this.
----------------------------*/

app.get("/api/field-data/clinicaltrials", async (req, res) => {
  const name = (req.query?.name || "").trim();
  if (!name) return res.status(400).json({ error: "name required" });

  const cacheKey = `clinicaltrials:${name.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  try {
    // ClinicalTrials.gov's query.cond/query.intr params are thesaurus-
    // expanded (Essie search), not exact-field matches — live-tested
    // query.cond=Sociology returns 6 "hits" whose actual condition strings
    // are things like "Psychosocial Problem" and "Social Functioning",
    // none of which is literally "Sociology". Trusting the API's own
    // match would misrepresent unrelated trials as being about the topic.
    // So: fetch candidates from both condition and intervention search,
    // then only keep studies whose OWN listed condition/intervention
    // string exactly equals (case-insensitive) the topic name — the same
    // "verify the exact string, don't trust the fuzzy search" pattern
    // resolve-species uses against GBIF's vernacular names.
    const fields = "NCTId,BriefTitle,OverallStatus,Phase,Condition,InterventionName,StartDateStruct";
    const [condData, intrData] = await Promise.all([
      fetchJSONTimeout(`https://clinicaltrials.gov/api/v2/studies?query.cond=${encodeURIComponent(name)}&pageSize=25&format=json&fields=${fields}`, {}, 8000).catch(() => null),
      fetchJSONTimeout(`https://clinicaltrials.gov/api/v2/studies?query.intr=${encodeURIComponent(name)}&pageSize=25&format=json&fields=${fields}`, {}, 8000).catch(() => null),
    ]);

    const lower = name.toLowerCase();
    const seen = new Map();
    for (const study of [...(condData?.studies || []), ...(intrData?.studies || [])]) {
      const p = study?.protocolSection;
      const conditions = p?.conditionsModule?.conditions || [];
      const interventions = (p?.armsInterventionsModule?.interventions || []).map(i => i.name).filter(Boolean);
      const matched = conditions.some(c => c.toLowerCase() === lower) || interventions.some(i => i.toLowerCase() === lower);
      if (!matched) continue;
      const nctId = p?.identificationModule?.nctId;
      if (!nctId || seen.has(nctId)) continue;
      seen.set(nctId, {
        nct_id:  nctId,
        title:   p?.identificationModule?.briefTitle || nctId,
        status:  p?.statusModule?.overallStatus || null,
        phase:   (p?.designModule?.phases || [])[0] || null,
        start:   p?.statusModule?.startDateStruct?.date || null,
        url:     `https://clinicaltrials.gov/study/${nctId}`,
      });
    }

    const trials = Array.from(seen.values()).slice(0, 8);
    if (!trials.length) return res.status(404).json({ error: "No matching clinical trials" });

    const payload = { total_matched: trials.length, trials };
    cacheSet(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/clinicaltrials failed:", err.message);
    res.status(502).json({ error: "ClinicalTrials.gov unavailable" });
  }
});

app.get("/api/field-data/uniprot", async (req, res) => {
  const name = (req.query?.name || "").trim();
  if (!name) return res.status(400).json({ error: "name required" });

  const cacheKey = `uniprot:${name.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  try {
    // protein_name: is a precise field match (not fuzzy/full-text) — live-
    // tested "Sociology" and "Aspirin" (a compound, not a protein) both
    // correctly return zero results rather than a loose/wrong match.
    // Without an organism filter, UniProt's default relevance ranking can
    // surface an obscure species' version over the well-known human one
    // (live-tested "Insulin" → returned a sea hare's insulin first) — try
    // human first since that's what's almost always meant in a general
    // research context, falling back to any organism if there's no human
    // match for this protein.
    const fields = "accession,organism_name,protein_name,gene_names,length,cc_function";
    const humanQuery = `protein_name:${name} AND reviewed:true AND organism_id:9606`;
    const anyQuery = `protein_name:${name} AND reviewed:true`;
    let data = await fetchJSONTimeout(
      `https://rest.uniprot.org/uniprotkb/search?query=${encodeURIComponent(humanQuery)}&fields=${fields}&format=json&size=1`,
      {}, 8000
    );
    if (!data?.results?.length) {
      data = await fetchJSONTimeout(
        `https://rest.uniprot.org/uniprotkb/search?query=${encodeURIComponent(anyQuery)}&fields=${fields}&format=json&size=1`,
        {}, 8000
      );
    }
    const entry = (data?.results || [])[0];
    if (!entry) return res.status(404).json({ error: "No UniProt match" });

    const functionText = (entry.comments || []).find(c => c.commentType === "FUNCTION")?.texts?.[0]?.value || null;
    const payload = {
      accession:      entry.primaryAccession,
      protein_name:   entry.proteinDescription?.recommendedName?.fullName?.value || name,
      gene_name:      entry.genes?.[0]?.geneName?.value || null,
      organism:       entry.organism?.scientificName || null,
      taxon_id:       entry.organism?.taxonId || null,
      length_aa:      entry.sequence?.length || null,
      function_text:  functionText ? (functionText.length > 280 ? functionText.slice(0, 277) + "…" : functionText) : null,
      uniprot_url:    `https://www.uniprot.org/uniprotkb/${entry.primaryAccession}/entry`,
    };

    cacheSet(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/uniprot failed:", err.message);
    res.status(502).json({ error: "UniProt unavailable" });
  }
});

app.get("/api/field-data/gene", async (req, res) => {
  const symbol = (req.query?.symbol || "").trim();
  if (!symbol) return res.status(400).json({ error: "symbol required" });

  const cacheKey = `gene:${symbol.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  try {
    // [sym] is an exact match against NCBI's curated gene-symbol field, not
    // a fuzzy/full-text search — live-tested "Climbing galaxias" and
    // "Inflammation" both correctly return zero hits rather than a loose
    // match, same precision guarantee the other field-data endpoints rely
    // on instead of a shape-based heuristic. Restricted to Homo sapiens
    // since that's what's almost always meant by a bare gene symbol on a
    // general research topic page.
    const searchData = await fetchJSONTimeout(
      `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=gene&term=${encodeURIComponent(symbol)}%5Bsym%5D+AND+Homo+sapiens%5Borgn%5D&retmode=json`,
      {}, 8000
    );
    const geneId = searchData?.esearchresult?.idlist?.[0];
    if (!geneId) return res.status(404).json({ error: "No gene match" });

    const summaryData = await fetchJSONTimeout(
      `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=gene&id=${geneId}&retmode=json`,
      {}, 8000
    );
    const entry = summaryData?.result?.[geneId];
    if (!entry) return res.status(404).json({ error: "No gene match" });

    const summary = entry.summary || null;
    const payload = {
      gene_id:        geneId,
      symbol:         entry.name || symbol,
      full_name:      entry.description || null,
      summary:        summary ? (summary.length > 500 ? summary.slice(0, 497) + "…" : summary) : null,
      chromosome:     entry.chromosome || null,
      map_location:   entry.maplocation || null,
      aliases:        entry.otheraliases ? entry.otheraliases.split(", ").filter(Boolean) : [],
      omim_id:        entry.mim?.[0] || null,
      organism:       entry.organism?.scientificname || null,
      ncbi_url:       `https://www.ncbi.nlm.nih.gov/gene/${geneId}`,
    };

    cacheSet(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/gene failed:", err.message);
    res.status(502).json({ error: "NCBI Gene unavailable" });
  }
});

// Curated external-ID properties worth surfacing — deliberately excludes
// ones we already show from a dedicated integration (IUCN ID P141, WoRMS ID
// P850, eBird taxon P3444) to avoid redundant panels for the same fact.
const WIKIDATA_ID_PROPS = {
  P231: { label: "CAS Number", url: null },
  P662: { label: "PubChem CID", url: id => `https://pubchem.ncbi.nlm.nih.gov/compound/${id}` },
  P592: { label: "ChEMBL ID", url: id => `https://www.ebi.ac.uk/chembl/explore/compound/${id}` },
  P352: { label: "UniProt ID", url: id => `https://www.uniprot.org/uniprotkb/${id}/entry` },
  P486: { label: "MeSH ID", url: id => `https://meshb.nlm.nih.gov/record/ui?ui=${id}` },
  P214: { label: "VIAF ID", url: id => `https://viaf.org/viaf/${id}` },
  P244: { label: "Library of Congress ID", url: id => `https://id.loc.gov/authorities/${id}` },
};

app.get("/api/field-data/wikidata", async (req, res) => {
  const name = (req.query?.name || "").trim();
  if (!name) return res.status(400).json({ error: "name required" });

  const cacheKey = `wikidata:${name.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  try {
    let entity = await wikidataEntityForEnwikiTitle(name).catch(() => null);
    let hit = entity ? { id: entity.id, description: entity.descriptions?.en?.value || null } : null;
    if (!entity) {
    const searchData = await fetchJSONTimeout(
      `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(name)}&language=en&format=json&limit=5`,
      { headers: { "User-Agent": WIKIMEDIA_UA } }, 8000
    );
    // wbsearchentities' top result isn't always the entity actually named
    // this — live-tested "Tūī" (the NZ bird) and the top hit was "TUI
    // Group" (a German travel company), with the real bird entity ("tūī")
    // only appearing further down for a plain "tui bird" query, not even
    // in this result set at all. Only trust a hit whose own label equals
    // the query after normalizing case and diacritics — showing nothing
    // is much better than showing the wrong entity's facts/image.
    const normalize = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const target = normalize(name);
    hit = (searchData?.search || []).find(r => normalize(r.label) === target);
    if (!hit?.id) return res.status(404).json({ error: "No confidently-matching Wikidata entity" });

    const entityData = await fetchJSONTimeout(
      `https://www.wikidata.org/wiki/Special:EntityData/${hit.id}.json`,
      { headers: { "User-Agent": WIKIMEDIA_UA } }, 8000
    );
    entity = entityData?.entities?.[hit.id];
    }
    const claims = entity?.claims || {};

    const identifiers = [];
    for (const [prop, meta] of Object.entries(WIKIDATA_ID_PROPS)) {
      const val = claims[prop]?.[0]?.mainsnak?.datavalue?.value;
      if (typeof val === "string" && val) {
        identifiers.push({ label: meta.label, value: val, url: meta.url ? meta.url(val) : null });
      }
    }

    let coords = null;
    const coordClaim = claims.P625?.[0]?.mainsnak?.datavalue?.value;
    if (coordClaim?.latitude != null && coordClaim?.longitude != null) {
      coords = { lat: coordClaim.latitude, lon: coordClaim.longitude };
    }

    const population = claims.P1082?.[0]?.mainsnak?.datavalue?.value?.amount || null;
    const image = claims.P18?.[0]?.mainsnak?.datavalue?.value || null;

    // Nothing worth showing at all — description alone isn't enough to
    // justify a panel when the Wikipedia article already covers it.
    if (!identifiers.length && !coords && !population && !image) {
      return res.status(404).json({ error: "No distinguishing Wikidata facts" });
    }

    const payload = {
      qid: hit.id,
      description: hit.description || null,
      identifiers,
      coords,
      population: population ? String(population).replace(/^\+/, "") : null,
      image_url: image ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(image)}?width=300` : null,
      wikidata_url: `https://www.wikidata.org/wiki/${hit.id}`,
    };

    cacheSet(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/wikidata failed:", err.message);
    res.status(502).json({ error: "Wikidata unavailable" });
  }
});

app.get("/api/field-data/earthquakes", async (req, res) => {
  const lat = parseFloat(req.query?.lat);
  const lon = parseFloat(req.query?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return res.status(400).json({ error: "lat/lon required" });

  const cacheKey = `earthquakes:${lat.toFixed(2)},${lon.toFixed(2)}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  try {
    const oneYearAgo = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const url = `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&latitude=${lat}&longitude=${lon}`
      + `&maxradiuskm=500&starttime=${oneYearAgo}&minmagnitude=4.5&orderby=magnitude&limit=5`;
    const data = await fetchJSONTimeout(url, {}, 8000);
    const features = data?.features || [];
    if (!features.length) return res.status(404).json({ error: "No significant recent earthquakes nearby" });

    const quakes = features.map(f => ({
      mag:   f.properties.mag,
      place: f.properties.place,
      time:  f.properties.time,
      url:   f.properties.url,
    }));

    const payload = { quakes, radius_km: 500, since: oneYearAgo };

    cacheSet(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/earthquakes failed:", err.message);
    res.status(502).json({ error: "USGS unavailable" });
  }
});

let _wbCountriesCache = null; // { at: timestamp, list: [{name, id}] }
async function getWorldBankCountries() {
  if (_wbCountriesCache && Date.now() - _wbCountriesCache.at < OA_TTL_MS) return _wbCountriesCache.list;
  const data = await fetchJSONTimeout("https://api.worldbank.org/v2/country?format=json&per_page=400", {}, 8000);
  const list = (data?.[1] || [])
    .filter(c => c.region?.id && c.region.id !== "NA") // World Bank uses region "Aggregates" (id NA) for non-country groupings
    .map(c => ({ name: c.name, id: c.id }));
  _wbCountriesCache = { at: Date.now(), list };
  return list;
}

const WB_INDICATORS = [
  { code: "NY.GDP.MKTP.CD", key: "gdp_usd", label: "GDP (current US$)" },
  { code: "SP.POP.TOTL", key: "population", label: "Population" },
  { code: "SP.DYN.LE00.IN", key: "life_expectancy", label: "Life expectancy (years)" },
];

app.get("/api/field-data/worldbank", async (req, res) => {
  const name = (req.query?.name || "").trim();
  if (!name) return res.status(400).json({ error: "name required" });

  const cacheKey = `worldbank:${name.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  try {
    const countries = await getWorldBankCountries();
    const match = countries.find(c => c.name.toLowerCase() === name.toLowerCase());
    if (!match) return res.status(404).json({ error: "Not a World Bank country" });

    const results = {};
    for (const ind of WB_INDICATORS) {
      const data = await fetchJSONTimeout(
        `https://api.worldbank.org/v2/country/${match.id}/indicator/${ind.code}?format=json&per_page=20`,
        {}, 8000
      ).catch(() => null); // fail soft per-indicator — World Bank's API is occasionally slow/flaky
      const rows = data?.[1] || [];
      const latest = rows.find(r => r.value != null);
      if (latest) results[ind.key] = { value: latest.value, year: latest.date };
    }
    if (!Object.keys(results).length) return res.status(404).json({ error: "No World Bank indicator data" });

    const payload = {
      country: match.name,
      indicators: results,
      worldbank_url: `https://data.worldbank.org/country/${match.id}`,
    };

    cacheSet(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/worldbank failed:", err.message);
    res.status(502).json({ error: "World Bank unavailable" });
  }
});

app.get("/api/field-data/geonames", async (req, res) => {
  const name = (req.query?.name || "").trim();
  if (!name) return res.status(400).json({ error: "name required" });
  const username = process.env.GEONAMES_USERNAME || "";
  if (!username) return res.status(404).json({ error: "GeoNames not configured" });

  const cacheKey = `geonames:${name.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  try {
    // name_equals turned out NOT to be a strict exact match despite its
    // name — live-tested "Tūī" (the NZ bird) and it matched "Province du
    // Tuy" (Burkina Faso) as the top hit, plus "Turaif" and "Tuhi" further
    // down: GeoNames appears to fold/ignore diacritics internally. Fetch a
    // few candidates and only trust one whose own toponymName equals the
    // query after the same case+diacritic normalization used for the
    // Wikidata fix, same "verify, don't just trust the API's own claimed
    // exact-match filter" lesson as that bug.
    const searchData = await fetchJSONTimeout(
      `http://api.geonames.org/searchJSON?name_equals=${encodeURIComponent(name)}&maxRows=5&orderby=population&username=${encodeURIComponent(username)}`,
      {}, 8000
    );
    const normalize = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const target = normalize(name);
    const hit = (searchData?.geonames || []).find(g => normalize(g.toponymName || g.name) === target);
    if (!hit?.geonameId) return res.status(404).json({ error: "No confidently-matching GeoNames place" });

    const detail = await fetchJSONTimeout(
      `http://api.geonames.org/getJSON?geonameId=${hit.geonameId}&username=${encodeURIComponent(username)}`,
      {}, 8000
    ).catch(() => null);

    const elevation = detail?.srtm3 ?? detail?.astergdem ?? null;
    const adminPath = [detail?.adminName1, detail?.adminName2].filter(Boolean).join(", ") || null;

    const payload = {
      name:          hit.toponymName || hit.name,
      feature_type:  hit.fcodeName || null,
      country:       hit.countryName || null,
      admin_area:    adminPath,
      population:    hit.population || null,
      elevation_m:   elevation,
      timezone:      detail?.timezone?.timeZoneId || null,
      wikipedia_url: detail?.wikipediaURL ? `https://${detail.wikipediaURL}` : null,
      geonames_url:  `https://www.geonames.org/${hit.geonameId}`,
    };

    cacheSet(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error("GET /api/field-data/geonames failed:", err.message);
    res.status(502).json({ error: "GeoNames unavailable" });
  }
});

/* ---------------------------
   Topic synthesis — Claude Haiku
----------------------------*/
app.get("/api/topic/synthesis", async (req, res) => {
  const conceptId = (req.query?.id || "").trim();
  if (!conceptId) return res.status(400).json({ error: "id required" });

  const cacheKey = `synthesis:${conceptId.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.json(cached);

  const anthropicKey = aiFeaturesEnabled() ? process.env.ANTHROPIC_API_KEY : null;
  if (!anthropicKey) return res.status(503).json({ error: "Synthesis not available" });

  try {
    // Fetch concept data from OpenAlex
    const concept = await fetchJSONTimeout(
      `https://api.openalex.org/concepts/${encodeURIComponent(conceptId)}`
      + `?select=display_name,description,works_count,cited_by_count,level,ancestors,related_concepts,counts_by_year`,
      { headers: { "User-Agent": "ScienceEcosystem/1.0" } }, 8000
    );
    if (!concept?.display_name) return res.status(404).json({ error: "Concept not found" });

    // Build trend description from counts_by_year
    const byYear = (concept.counts_by_year || []).sort((a,b) => a.year - b.year);
    const recent = byYear.slice(-5);
    const trend = recent.length >= 2
      ? (recent[recent.length-1].works_count > recent[0].works_count ? "growing" : "declining")
      : "stable";
    const recentAvg = recent.length
      ? Math.round(recent.reduce((s,r) => s + r.works_count, 0) / recent.length)
      : null;

    const ancestors = (concept.ancestors || []).slice(0, 5).map(a => a.display_name).join(" → ");
    const related   = (concept.related_concepts || []).slice(0, 8).map(r => r.display_name).join(", ");

    const prompt = `You are writing a concise scientific topic overview for a research platform. Write 2–3 short paragraphs summarising the scientific landscape of "${concept.display_name}" based on the data below. Focus on: what this field studies, its scale in the literature, how it connects to related fields, and its current research activity. Write for a researcher audience. Do not mention ScienceEcosystem. Do not add headers. Be specific and factual.

Data:
- Field: ${concept.display_name}
- Description: ${concept.description || "not available"}
- Hierarchy: ${ancestors || "not available"}
- Related fields: ${related || "not available"}
- Total papers in OpenAlex: ${concept.works_count?.toLocaleString("en") || "unknown"}
- Total citations: ${concept.cited_by_count?.toLocaleString("en") || "unknown"}
- Publication trend: ${trend}${recentAvg ? `, averaging ${recentAvg} new papers/year recently` : ""}`;

    const aiResp = await fetchJSONTimeout(
      "https://api.anthropic.com/v1/messages",
      {
        method: "POST",
        headers: {
          "x-api-key": anthropicKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: "claude-haiku-4-5",
          max_tokens: 400,
          messages: [{ role: "user", content: prompt }],
        }),
      },
      20000
    );

    const text = aiResp?.content?.[0]?.text?.trim() || "";
    if (!text) return res.status(502).json({ error: "Synthesis generation failed" });

    const payload = { synthesis: text, concept: concept.display_name };
    // Cache 7 days — topic synthesis is stable
    OA_CACHE.set(cacheKey, { value: payload, expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000 });
    res.json(payload);
  } catch (err) {
    console.error("GET /api/topic/synthesis failed:", err.message);
    res.status(502).json({ error: "Synthesis unavailable" });
  }
});

/* ---------------------------
   Identity + alerts + activity
----------------------------*/
app.get("/api/identity/status", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  try {
    const row = await getIdentity(sess.orcid);
    res.json({
      orcid: true,
      github: !!row.github,
      scholar: !!row.scholar,
      osf: !!row.osf,
      zenodo: !!row.zenodo,
      last_sync: row.last_sync ? new Date(row.last_sync).toISOString() : null
    });
  } catch (e) {
    console.error("GET /api/identity/status failed:", e);
    res.status(500).json({ error: "Failed to load identity status" });
  }
});

app.post("/api/identity/sync", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  try {
    await markIdentitySync(sess.orcid);
    res.json({ ok: true, last_sync: new Date().toISOString() });
  } catch (e) {
    console.error("POST /api/identity/sync failed:", e);
    res.status(500).json({ error: "Failed to sync" });
  }
});

["github","scholar","osf","zenodo"].forEach(provider => {
  app.post(`/auth/${provider}/disconnect`, async (req, res) => {
    const sess = await requireAuth(req, res); if (!sess) return;
    try {
      await setIdentityField(sess.orcid, provider, false);
      res.status(204).end();
    } catch (e) {
      console.error(`POST /auth/${provider}/disconnect failed:`, e);
      res.status(500).json({ error: "Failed to disconnect" });
    }
  });
});

app.get("/api/alerts", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  try {
    const { rows } = await pool.query(
      `SELECT t.id, t.title, t.due_at, t.project_id
       FROM project_tasks t
       JOIN projects p ON p.id = t.project_id
       WHERE p.orcid=$1
         AND t.due_at IS NOT NULL
         AND t.status NOT IN ('done','closed','completed')
       ORDER BY t.due_at ASC
       LIMIT 30`,
      [sess.orcid]
    );
    const alerts = rows.map(r => ({
      id: r.id,
      type: "task",
      title: r.title,
      due_at: r.due_at,
      link: r.project_id ? `/project.html?id=${r.project_id}#tasks` : null
    }));
    res.json(alerts);
  } catch (e) {
    console.error("GET /api/alerts failed:", e);
    res.status(500).json({ error: "Failed to load alerts" });
  }
});

app.get("/api/activity", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const scope = req.query?.scope || "all";
  const projectId = req.query?.project_id ? Number(req.query.project_id) : null;
  try {
    const params = [sess.orcid];
    let where = "orcid = $1";
    if (scope && scope !== "all") { params.push(scope); where += ` AND scope = $${params.length}`; }
    if (projectId) { params.push(projectId); where += ` AND project_id = $${params.length}`; }
    const { rows } = await pool.query(
      `SELECT id, verb, object, link, created_at
       FROM activity_log
       WHERE ${where}
       ORDER BY created_at DESC
       LIMIT 40`,
      params
    );
    res.json(rows.map(r => ({
      id: r.id,
      verb: r.verb,
      object: r.object,
      link: r.link,
      when: r.created_at
    })));
  } catch (e) {
    console.error("GET /api/activity failed:", e);
    res.status(500).json({ error: "Failed to load activity" });
  }
});

// Followed authors (requires login)
app.get("/api/follows", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  try {
    res.json(await followsList(sess.orcid));
  } catch (e) {
    console.error("GET /api/follows failed:", e);
    res.status(500).json({ error: "Failed to load follows" });
  }
});

app.post("/api/follows", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const { author_id, name } = req.body || {};
  if (!author_id) return res.status(400).json({ error: "author_id required" });
  try {
    await followAdd(sess.orcid, String(author_id), String(name || author_id));
    res.json({ ok: true });
  } catch (e) {
    console.error("POST /api/follows failed:", e);
    res.status(500).json({ error: "Failed to save follow" });
  }
});

app.delete("/api/follows/:authorId", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  try {
    await followDel(sess.orcid, String(req.params.authorId));
    res.json({ ok: true });
  } catch (e) {
    console.error("DELETE /api/follows/:authorId failed:", e);
    res.status(500).json({ error: "Failed to remove follow" });
  }
});

// Scimago (SJR) lookup — not signed-in-gated, just reads whatever's been
// imported into journal_scimago_rankings (see scripts/import-scimago-
// rankings.js). No live external call here: Scimago's own site blocks
// automated requests with a Cloudflare challenge, confirmed directly, so
// this table is only ever as fresh as the last manual annual import —
// found:false just means either this journal's ISSN isn't in that import,
// or no import has been run yet.
app.get("/api/journal/scimago", async (req, res) => {
  const issns = [req.query?.issn, req.query?.issnl]
    .map(v => String(v || "").replace(/[^0-9Xx]/g, "").toUpperCase())
    .filter(Boolean);
  if (!issns.length) return res.status(400).json({ found: false, error: "issn or issnl required" });
  try {
    const { rows } = await pool.query(
      `SELECT title, sjr, sjr_best_quartile, h_index, categories, year
       FROM journal_scimago_rankings WHERE issn = ANY($1) LIMIT 1`,
      [issns]
    );
    if (!rows.length) return res.json({ found: false });
    res.json({ found: true, ...rows[0], sjr: rows[0].sjr != null ? Number(rows[0].sjr) : null });
  } catch (e) {
    console.error("GET /api/journal/scimago failed:", e);
    res.status(500).json({ found: false });
  }
});

app.get("/api/followed-sources", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  try {
    res.json(await followedSourcesList(sess.orcid));
  } catch (e) {
    console.error("GET /api/followed-sources failed:", e);
    res.status(500).json({ error: "Failed to load followed sources" });
  }
});

app.post("/api/followed-sources", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const { source_id, name } = req.body || {};
  if (!source_id) return res.status(400).json({ error: "source_id required" });
  try {
    await followedSourceAdd(sess.orcid, String(source_id), String(name || source_id));
    res.json({ ok: true });
  } catch (e) {
    console.error("POST /api/followed-sources failed:", e);
    res.status(500).json({ error: "Failed to save followed source" });
  }
});

app.delete("/api/followed-sources/:sourceId", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  try {
    await followedSourceDel(sess.orcid, String(req.params.sourceId));
    res.json({ ok: true });
  } catch (e) {
    console.error("DELETE /api/followed-sources/:sourceId failed:", e);
    res.status(500).json({ error: "Failed to remove followed source" });
  }
});

/* ---------------------------
   NEW: Collections API
----------------------------*/
// Returns the caller's access level for a collection: 'owner' (the
// collections.orcid row itself) | 'editor' | 'viewer' (accepted
// collection_members row) | null (no access at all). Every collection
// route below goes through this instead of a bare WHERE orcid=$1 check,
// so a shared collection's collaborators get real (not just cosmetic)
// access.
async function collectionRole(orcid, collectionId) {
  const own = await pool.query(`SELECT id FROM collections WHERE id=$1 AND orcid=$2`, [collectionId, orcid]);
  if (own.rowCount) return "owner";
  const mem = await pool.query(
    `SELECT role FROM collection_members WHERE collection_id=$1 AND orcid=$2 AND accepted_at IS NOT NULL`,
    [collectionId, orcid]
  );
  return mem.rowCount ? mem.rows[0].role : null;
}

app.get("/api/collections", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  // Owned collections + collections shared with me (accepted membership only
  // — a pending invite doesn't grant visibility until accepted).
  const { rows } = await pool.query(
    `SELECT DISTINCT c.id, c.name, c.parent_id, c.deleted_at, c.orcid AS owner_orcid,
            CASE WHEN c.orcid=$1 THEN 'owner' ELSE cm.role END AS role
     FROM collections c
     LEFT JOIN collection_members cm
       ON cm.collection_id=c.id AND cm.orcid=$1 AND cm.accepted_at IS NOT NULL
     WHERE c.orcid=$1 OR cm.orcid=$1
     ORDER BY c.name`,
    [sess.orcid]
  );
  res.json(rows);
});

app.post("/api/collections", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const { name, parent_id } = req.body || {};
  if (!name) return res.status(400).json({ error: "name required" });
  if (parent_id) {
    // Creating a subcollection under a shared parent stays owner-only for
    // now — editors can contribute items, not restructure the hierarchy.
    const p = await pool.query(`SELECT id FROM collections WHERE orcid=$1 AND id=$2`, [sess.orcid, Number(parent_id)]);
    if (!p.rowCount) return res.status(400).json({ error: "parent not found" });
  }
  const out = await pool.query(
    `INSERT INTO collections (orcid, name, parent_id) VALUES ($1,$2,$3)
     RETURNING id, name, parent_id`,
    [sess.orcid, String(name), parent_id ? Number(parent_id) : null]
  );
  res.status(201).json(out.rows[0]);
});

// Rename/move/soft-delete the collection itself stays owner-only — a
// deliberate, documented scope decision, not an oversight: editors can
// contribute items to a shared collection, but shouldn't be able to rename
// or delete the shared container out from under everyone else. Matches how
// most sharing tools scope "editor" to content, not container management.
app.patch("/api/collections/:id", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const body = req.body || {};
  const sets = [], vals = [sess.orcid, Number(req.params.id)];
  if (typeof body.name === "string" && body.name.trim()) {
    vals.push(body.name.trim()); sets.push(`name=$${vals.length}`);
  }
  if ("parent_id" in body) {
    vals.push(body.parent_id != null ? Number(body.parent_id) : null);
    sets.push(`parent_id=$${vals.length}`);
  }
  if ("deleted_at" in body) {
    vals.push(body.deleted_at || null); sets.push(`deleted_at=$${vals.length}`);
  }
  if (!sets.length) return res.status(400).json({ error: "Nothing to update" });
  const out = await pool.query(
    `UPDATE collections SET ${sets.join(",")} WHERE orcid=$1 AND id=$2
     RETURNING id, name, parent_id, deleted_at`,
    vals
  );
  if (!out.rowCount) return res.status(404).json({ error: "not found" });
  res.json(out.rows[0]);
});

app.delete("/api/collections/:id", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  await pool.query(`DELETE FROM collections WHERE orcid=$1 AND id=$2`, [sess.orcid, Number(req.params.id)]);
  res.status(204).end();
});

/* ---------------------------
   Collection Items API — owner or editor can add/remove; any accepted
   member (viewer or editor) can read. See collectionRole() above.
----------------------------*/
app.post("/api/collections/:id/items", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const cid = Number(req.params.id);
  const { id, title, doi, year, venue, authors, openalex_id } = req.body || {};
  if (!id) return res.status(400).json({ error: "paper id required" });

  const role = await collectionRole(sess.orcid, cid);
  if (!role) return res.status(404).json({ error: "collection not found" });
  if (role === "viewer") return res.status(403).json({ error: "Viewers can't add items — ask the owner for editor access" });

  // Denormalize display fields onto the row itself (see the migration
  // comment above) so any member can see full item details without needing
  // this paper in their own personal library_items. Backfill from the
  // caller's own library item when the client didn't already send them —
  // covers "add from my library" call sites with no client changes needed.
  let fields = { title, doi, year, venue, authors, openalex_id };
  if (!fields.title) {
    const own = await pool.query(
      `SELECT title, doi, year, venue, authors, openalex_id FROM library_items WHERE orcid=$1 AND id=$2`,
      [sess.orcid, String(id)]
    );
    if (own.rowCount) fields = own.rows[0];
  }

  await pool.query(
    `INSERT INTO collection_items (orcid, collection_id, paper_id, title, doi, year, venue, authors, openalex_id, added_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$1)
     ON CONFLICT (collection_id, paper_id) DO NOTHING`,
    [sess.orcid, cid, String(id), fields.title || null, fields.doi || null,
     fields.year ? Number(fields.year) : null, fields.venue || null, fields.authors || null, fields.openalex_id || null]
  );
  res.status(201).json({ ok: true });
});

app.delete("/api/collections/:id/items/:paperId", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const cid = Number(req.params.id);
  const role = await collectionRole(sess.orcid, cid);
  if (!role) return res.status(404).json({ error: "collection not found" });
  if (role === "viewer") return res.status(403).json({ error: "Viewers can't remove items" });
  // Not scoped to the caller's own orcid — an editor can remove an item any
  // member added, since it's a shared pool now, not each member's own tags.
  await pool.query(
    `DELETE FROM collection_items WHERE collection_id=$1 AND paper_id=$2`,
    [cid, String(req.params.paperId)]
  );
  res.status(204).end();
});

// Full item list for a shared collection — deliberately independent of the
// caller's own library_items (that's the whole point, see the migration
// comment above). Any accepted member (viewer or editor) can read.
app.get("/api/collections/:id/items", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const cid = Number(req.params.id);
  const role = await collectionRole(sess.orcid, cid);
  if (!role) return res.status(404).json({ error: "collection not found" });
  const { rows } = await pool.query(
    `SELECT paper_id AS id, title, doi, year, venue, authors, openalex_id, added_by
     FROM collection_items WHERE collection_id=$1 ORDER BY title`,
    [cid]
  );
  res.json(rows);
});

// Invite links, not email — see the collection_invites migration comment.
// Creating a link is owner-only, to avoid uncontrolled invite chains.
app.post("/api/collections/:id/invite", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const cid = Number(req.params.id);
  const role = await collectionRole(sess.orcid, cid);
  if (role !== "owner") return res.status(403).json({ error: "Only the owner can create invite links" });
  const inviteRole = req.body?.role === "editor" ? "editor" : "viewer";
  const token = crypto.randomBytes(24).toString("hex");
  await pool.query(
    `INSERT INTO collection_invites (token, collection_id, role, created_by, expires_at)
     VALUES ($1,$2,$3,$4, now() + interval '30 days')`,
    [token, cid, inviteRole, sess.orcid]
  );
  res.status(201).json({ token, role: inviteRole });
});

app.post("/api/collections/accept-invite", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const token = String(req.body?.token || "");
  if (!token) return res.status(400).json({ error: "token required" });
  const inv = await pool.query(
    `SELECT collection_id, role FROM collection_invites WHERE token=$1 AND expires_at > now()`,
    [token]
  );
  if (!inv.rowCount) return res.status(404).json({ error: "This invite link is invalid or has expired" });
  const { collection_id, role } = inv.rows[0];
  const col = await pool.query(`SELECT id, name, orcid FROM collections WHERE id=$1`, [collection_id]);
  if (!col.rowCount) return res.status(404).json({ error: "Collection no longer exists" });
  if (col.rows[0].orcid === sess.orcid) return res.json({ ok: true, collection: col.rows[0], already_owner: true });
  await pool.query(
    `INSERT INTO collection_members (collection_id, orcid, role, accepted_at)
     VALUES ($1,$2,$3, now())
     ON CONFLICT (collection_id, orcid) DO UPDATE SET role=EXCLUDED.role, accepted_at=now()`,
    [collection_id, sess.orcid, role]
  );
  res.json({ ok: true, collection: col.rows[0] });
});

// Manage members — owner only (viewing who has access is also sensitive).
app.get("/api/collections/:id/members", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const cid = Number(req.params.id);
  const role = await collectionRole(sess.orcid, cid);
  if (role !== "owner") return res.status(403).json({ error: "Only the owner can view members" });
  const { rows } = await pool.query(
    `SELECT cm.orcid, cm.role, cm.accepted_at, u.name
     FROM collection_members cm LEFT JOIN users u ON u.orcid=cm.orcid
     WHERE cm.collection_id=$1 ORDER BY cm.invited_at`,
    [cid]
  );
  res.json(rows);
});

app.delete("/api/collections/:id/members/:orcid", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const cid = Number(req.params.id);
  const role = await collectionRole(sess.orcid, cid);
  if (role !== "owner") return res.status(403).json({ error: "Only the owner can remove members" });
  await pool.query(`DELETE FROM collection_members WHERE collection_id=$1 AND orcid=$2`, [cid, req.params.orcid]);
  res.status(204).end();
});

/* ---------------------------
   NEW: Library full + membership
----------------------------*/
// --- replace the whole /api/library/full handler with this ---
// Which folders one library item is in — for the "Saved ✓" menu on paper
// cards (tick/untick folders without opening the library). Owned folders and
// shared folders the user has joined, whoever added the item there.
app.get("/api/library/item-collections", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const id = String(req.query.id || "").trim();
  if (!id) return res.status(400).json({ error: "id required" });
  const { rows } = await pool.query(
    `SELECT DISTINCT ci.collection_id
     FROM collection_items ci
     JOIN collections c ON c.id = ci.collection_id AND c.deleted_at IS NULL
     LEFT JOIN collection_members cm
       ON cm.collection_id = c.id AND cm.orcid = $1 AND cm.accepted_at IS NOT NULL
     WHERE ci.paper_id = $2 AND (c.orcid = $1 OR cm.orcid = $1)`,
    [sess.orcid, id]
  );
  res.json({ collection_ids: rows.map(r => Number(r.collection_id)) });
});

app.get("/api/library/full", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;

  try {
    // Single round-trip: items + aggregated collection_ids
    const { rows } = await pool.query(
      `
      SELECT
        li.id,
        li.title,
        li.openalex_id,
        li.openalex_url,
        li.doi,
        li.year,
        li.venue,
        li.authors,
        li.cited_by,
        li.abstract,
        li.pdf_url,
        li.local_pdf_path,
        li.zotero_key,
        li.zotero_version,
        li.last_synced_at,
        li.tags,
        li.notes_raw,
        li.collection_ids_zotero,
        li.deleted_at,
        li.item_type,
        li.extra_fields,
        li.read_status,
        COALESCE(li.meta_fresh, FALSE) AS meta_fresh,
        li.meta_checked_at,
        (SELECT count(*)::int FROM library_attachments la WHERE la.orcid = $1 AND la.paper_id = li.id) AS attachment_count,
        COALESCE(ARRAY_AGG(ci.collection_id) FILTER (WHERE ci.collection_id IS NOT NULL), '{}') AS collection_ids
      FROM library_items li
      LEFT JOIN collection_items ci
        ON ci.orcid = li.orcid AND ci.paper_id = li.id
      WHERE li.orcid = $1
      GROUP BY
        li.id, li.title, li.openalex_id, li.openalex_url, li.doi, li.year,
        li.venue, li.authors, li.cited_by, li.abstract, li.pdf_url, li.local_pdf_path, li.zotero_key,
        li.zotero_version, li.last_synced_at, li.tags, li.notes_raw, li.collection_ids_zotero,
        li.deleted_at, li.item_type, li.extra_fields, li.read_status, li.meta_fresh, li.meta_checked_at
      ORDER BY li.title;
      `,
      [sess.orcid]
    );

    res.json(rows);
  } catch (e) {
    console.error("GET /api/library/full failed:", e);
    res.status(500).json({ error: String(e?.message || e) });
  }
});


/* ---------------------------
   NEW: Refresh one item metadata
----------------------------*/
app.post("/api/items/:id/refresh", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const id = String(req.params.id);
  try {
    const idTail = id.replace(/^https?:\/\/openalex\.org\//i, "");
    const meta = await hydrateWorkMeta(idTail);

    const upd = await pool.query(
      `UPDATE library_items SET
        title=$1, openalex_id=$2, openalex_url=$3, doi=$4, year=$5, venue=$6,
        authors=$7, cited_by=$8, abstract=$9, pdf_url=$10,
        item_type=$11, extra_fields=$12, meta_fresh=TRUE
       WHERE orcid=$13 AND id=$14
       RETURNING id, title, openalex_id, openalex_url, doi, year, venue, authors,
                 cited_by, abstract, pdf_url, local_pdf_path, item_type, extra_fields, read_status, meta_fresh`,
      [
        meta.title, meta.openalex_id, meta.openalex_url, meta.doi, meta.year, meta.venue,
        meta.authors, meta.cited_by, meta.abstract, meta.pdf_url,
        meta.item_type, meta.extra_fields ? JSON.stringify(meta.extra_fields) : null,
        sess.orcid, id
      ]
    );
    if (!upd.rowCount) return res.status(404).json({ error: "Library item not found" });
    res.json({ item: upd.rows[0] });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
});

// Book details by ISBN, the way Zotero's "Add Item by Identifier" does it:
// Library of Congress catalogue first (MODS over SRU: place, publisher,
// edition, page count), then Open Library for what's still missing. Both
// free, no key. Cached in memory 30 days (misses 1 day).
const ISBN_CACHE = new BoundedCache({ name: "isbn", maxEntries: 3000, maxBytes: 2 * 1024 * 1024 });
async function isbnBookDetails(isbnRaw) {
  const isbn = String(isbnRaw || "").replace(/[^0-9Xx]/g, "");
  if (isbn.length !== 10 && isbn.length !== 13) return null;
  const hit = ISBN_CACHE.get(isbn);
  if (hit && hit.exp > Date.now()) return hit.value;
  const out = {};
  const pagesFrom = (s) => { const m = String(s || "").match(/(\d{2,5})\s*(?:p\b|pages|pp)/i); return m ? m[1] : null; };
  try {
    const r = await fetch(`http://lx2.loc.gov:210/LCDB?operation=searchRetrieve&version=1.1&query=bath.isbn=${isbn}&maximumRecords=1&recordSchema=mods`,
      { signal: AbortSignal.timeout(6000) });
    if (r.ok) {
      const x = await r.text();
      const tag = (re) => { const m = x.match(re); return m ? m[1].replace(/&amp;/g, "&").replace(/\s*[:;,/]\s*$/, "").trim() : null; };
      const place = tag(/<placeTerm type="text">([^<]+)</);
      if (place && !/^\[?s\.\s?l\.?\]?$/i.test(place)) out.place = place.replace(/^\[|\]$/g, "");
      const pub = tag(/<publisher>([^<]+)</); if (pub) out.publisher = pub;
      const ed = tag(/<edition>([^<]+)</); if (ed) out.edition = ed;
      const pg = pagesFrom(tag(/<extent>([^<]+)</)); if (pg) out.num_pages = pg;
    }
  } catch { /* LoC down or slow */ }
  if (!out.place || !out.num_pages || !out.publisher) {
    try {
      const r = await fetch(`https://openlibrary.org/isbn/${isbn}.json`, { signal: AbortSignal.timeout(6000), headers: { "User-Agent": "ScienceEcosystem (library metadata)" } });
      if (r.ok) {
        const d = await r.json();
        if (!out.place && Array.isArray(d.publish_places) && d.publish_places[0]) out.place = String(d.publish_places[0]);
        if (!out.publisher && Array.isArray(d.publishers) && d.publishers[0]) out.publisher = String(d.publishers[0]);
        if (!out.num_pages && d.number_of_pages) out.num_pages = String(d.number_of_pages);
        if (!out.edition && d.edition_name) out.edition = String(d.edition_name).replace(/\.$/, "");
        if (Array.isArray(d.series) && d.series[0]) out.series = String(d.series[0]);
      }
    } catch { /* Open Library down */ }
  }
  const value = Object.keys(out).length ? out : null;
  ISBN_CACHE.set(isbn, { value, exp: Date.now() + (value ? 30 : 1) * 864e5 });
  if (ISBN_CACHE.size > 5000) ISBN_CACHE.delete(ISBN_CACHE.keys().next().value);
  return value;
}

// Fill in a library item's missing details (volume, issue, pages, ISSN,
// publisher, journal, year, type) from OpenAlex, then Crossref for what
// OpenAlex lacks. Never overwrites anything the item already has — edits the
// user made stay. Items added before every add path saved these (PDF import,
// Retrieve metadata, Zotero sync, MCP) are completed the first time they're
// opened. The client asks at most once a month per item (meta_checked_at).
app.post("/api/items/:id/fill-missing", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const id = String(req.params.id);
  try {
    const { rows } = await pool.query(
      `SELECT doi, openalex_id, item_type, venue, year, extra_fields FROM library_items WHERE orcid=$1 AND id=$2`,
      [sess.orcid, id]
    );
    if (!rows.length) return res.status(404).json({ error: "Library item not found" });
    const it = rows[0];
    const doi = normalizeDoi(it.doi || "");
    const oaId = normalizeOpenAlexId(it.openalex_id || "") || (/^W\d+$/i.test(id) ? id : "");
    const have = it.extra_fields && typeof it.extra_fields === "object" ? it.extra_fields : {};
    const found = {};
    let itemType = null, venue = null, year = null;
    if (oaId || doi) {
      try {
        const qs = new URLSearchParams();
        if (OPENALEX_API_KEY) qs.set("api_key", OPENALEX_API_KEY);
        qs.set("mailto", OPENALEX_MAILTO);
        const work = await fetchJSONTimeout(`${OPENALEX}/works/${encodeURIComponent(oaId || `doi:${doi}`)}?${qs}`, {}, OPENALEX_TIMEOUT_MS);
        itemType = oaItemType(work);
        Object.assign(found, oaExtraFields(work, it.item_type || itemType) || {});
        venue = work?.primary_location?.source?.display_name || null;
        year = work.publication_year ?? null;
      } catch { /* OpenAlex down or unknown work: Crossref below may still help */ }
      const missing = (k) => !String(have[k] ?? "").trim() && !found[k];
      const t = it.item_type || itemType || "journal-article";
      const bookish = /^(book|book-chapter|conference-paper|encyclopedia-article|dictionary-entry)$/.test(t);
      const want = bookish
        ? (t === "book" ? ["publisher", "place", "isbn"] : ["pages", "publisher", "place", "isbn"])
        : ["volume", "pages", "issue"];
      if (doi && (want.some(missing) || (t !== "book" && !(it.venue || venue)))) {
        const c = await crossrefCsl(doi).catch(() => null);
        if (c && bookish) {
          if (c.publisher && !found.publisher) found.publisher = String(c.publisher);
          if (c["publisher-place"] && !found.place) found.place = String(c["publisher-place"]);
          const isbn = Array.isArray(c.ISBN) ? c.ISBN[0] : c.ISBN;
          if (isbn && !found.isbn) found.isbn = isbn;
          if (c.edition && !found.edition) found.edition = String(c.edition);
          if (c["collection-title"] && !found.series) found.series = String(c["collection-title"]);
          // Crossref's book records put the book series in container-title
          if (t === "book" && c["container-title"] && !found.series) found.series = String(c["container-title"]);
          if (Array.isArray(c.editor) && c.editor.length && !found.editors) {
            found.editors = c.editor.map(n => n.literal || [n.given, n.family].filter(Boolean).join(" ")).filter(Boolean).join(", ");
          }
        }
        if (c) {
          if (c.volume && !found.volume) found.volume = String(c.volume);
          if (c.issue && !found.issue) found.issue = String(c.issue);
          if (c.page && !found.pages) found.pages = String(c.page).replace(/\s*[-–—]+\s*/, "–");
          const issn = Array.isArray(c.ISSN) ? c.ISSN[0] : c.ISSN;
          if (issn && !found.issn) found.issn = issn;
          if (!venue && c["container-title"] && t !== "book") venue = Array.isArray(c["container-title"]) ? c["container-title"][0] : c["container-title"];
          if (!year && c.issued?.["date-parts"]?.[0]?.[0]) year = Number(c.issued["date-parts"][0][0]) || null;
        }
      }
    }
    // Books and chapters: place, publisher, edition, # of pages from the ISBN
    const tt = it.item_type || itemType || "";
    const isbn = String(have.isbn || found.isbn || "").split(/[\s,;]+/)[0];
    const emptyIn = (k) => !String(have[k] ?? "").trim() && !found[k];
    if (isbn && /^(book|book-chapter|encyclopedia-article|dictionary-entry)$/.test(tt)
        && ["place", "publisher", tt === "book" ? "num_pages" : "place"].some(emptyIn)) {
      const b = await isbnBookDetails(isbn);
      if (b) for (const [k, v] of Object.entries(b)) {
        if (k === "num_pages" && tt !== "book") continue;   // a chapter has its own pages
        if (emptyIn(k)) found[k] = v;
      }
    }
    const { rows: upd } = await pool.query(
      `UPDATE library_items SET
         extra_fields=${MERGE_EXTRA_SQL("$3")},
         item_type=COALESCE(item_type, $4),
         venue=COALESCE(NULLIF(venue, ''), $5),
         year=COALESCE(year, $6),
         meta_checked_at=now()
       WHERE orcid=$1 AND id=$2
       RETURNING item_type, extra_fields, venue, year, meta_checked_at`,
      [sess.orcid, id, Object.keys(found).length ? JSON.stringify(found) : null, itemType,
       // types without a container (book, thesis, report…): OpenAlex's "source" is a series or repository
       ITEM_SCHEMA.TYPES[tt || "journal-article"]?.venue ? venue : null, year]
    );
    res.json({ item: upd[0] });
  } catch (e) {
    console.error("POST /api/items/:id/fill-missing failed:", e);
    res.status(500).json({ error: "Could not look up the details" });
  }
});

/* ---------------------------
   NEW: Notes API
----------------------------*/
// ── Screening (systematic reviews) — scripts/screening.js ──
const SCREEN_SCOPE_RE = /^(all|c:\d{1,12})$/;
const SCREEN_DECISIONS = new Set(["include", "exclude", "maybe"]);
app.get("/api/screening", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const scope = String(req.query.scope || "");
  if (!SCREEN_SCOPE_RE.test(scope)) return res.status(400).json({ error: "bad scope" });
  const [d, st] = await Promise.all([
    pool.query(`SELECT item_id, stage, decision, reason, note, updated_at FROM screening_decisions WHERE orcid=$1 AND scope=$2`, [sess.orcid, scope]),
    pool.query(`SELECT data FROM screening_settings WHERE orcid=$1 AND scope=$2`, [sess.orcid, scope]),
  ]);
  res.json({ decisions: d.rows, settings: st.rows[0]?.data || {} });
});
app.put("/api/screening/decision", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const { scope, item_id, stage, decision } = req.body || {};
  if (!SCREEN_SCOPE_RE.test(String(scope || ""))) return res.status(400).json({ error: "bad scope" });
  if (!item_id || String(item_id).length > 300) return res.status(400).json({ error: "item_id required" });
  if (!["ta", "ft"].includes(stage)) return res.status(400).json({ error: "bad stage" });
  if (decision == null || decision === "") {
    await pool.query(`DELETE FROM screening_decisions WHERE orcid=$1 AND scope=$2 AND item_id=$3 AND stage=$4`, [sess.orcid, scope, String(item_id), stage]);
    return res.json({ ok: true, cleared: true });
  }
  if (!SCREEN_DECISIONS.has(decision)) return res.status(400).json({ error: "bad decision" });
  const reason = req.body.reason ? String(req.body.reason).slice(0, 200) : null;
  const note = req.body.note ? String(req.body.note).slice(0, 2000) : null;
  await pool.query(
    `INSERT INTO screening_decisions (orcid, scope, item_id, stage, decision, reason, note, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7, now())
     ON CONFLICT (orcid, scope, item_id, stage) DO UPDATE SET decision=EXCLUDED.decision, reason=EXCLUDED.reason, note=EXCLUDED.note, updated_at=now()`,
    [sess.orcid, scope, String(item_id), stage, decision, reason, note]
  );
  res.json({ ok: true });
});
app.put("/api/screening/settings", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const scope = String(req.body?.scope || "");
  if (!SCREEN_SCOPE_RE.test(scope)) return res.status(400).json({ error: "bad scope" });
  const data = req.body?.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return res.status(400).json({ error: "data object required" });
  const json = JSON.stringify(data);
  if (json.length > 20000) return res.status(413).json({ error: "settings too large" });
  await pool.query(
    `INSERT INTO screening_settings (orcid, scope, data, updated_at) VALUES ($1,$2,$3::jsonb, now())
     ON CONFLICT (orcid, scope) DO UPDATE SET data=EXCLUDED.data, updated_at=now()`,
    [sess.orcid, scope, json]
  );
  res.json({ ok: true });
});

app.get("/api/notes", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const { paper_id } = req.query;
  if (!paper_id) return res.status(400).json({ error: "paper_id required" });
  const { rows } = await pool.query(
    `SELECT id, text, created_at FROM notes
     WHERE orcid=$1 AND paper_id=$2
     ORDER BY created_at DESC`,
    [sess.orcid, String(paper_id)]
  );
  res.json(rows);
});

app.post("/api/notes", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const { paper_id, text } = req.body || {};
  if (!paper_id || !text) return res.status(400).json({ error: "paper_id and text required" });
  const out = await pool.query(
    `INSERT INTO notes (orcid, paper_id, text)
     VALUES ($1, $2, $3)
     RETURNING id, text, created_at`,
    [sess.orcid, String(paper_id), String(text)]
  );
  res.status(201).json(out.rows[0]);
});

app.delete("/api/notes/:id", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  await pool.query(`DELETE FROM notes WHERE orcid=$1 AND id=$2`, [sess.orcid, Number(req.params.id)]);
  res.status(204).end();
});

/* ---------------------------
   Projects API
----------------------------*/
app.get("/api/projects", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const q = (req.query?.q || "").trim();
  const stage = (req.query?.stage || "").trim();
  const sort = (req.query?.sort || "recent").trim();
  const limit = Math.min(Math.max(Number(req.query?.limit) || 20, 1), 100);

  try {
    const params = [sess.orcid];
    let where = "p.orcid = $1";
    if (q) { params.push(`%${q}%`); where += ` AND (p.title ILIKE $${params.length} OR p.summary ILIKE $${params.length})`; }
    if (stage) { params.push(stage); where += ` AND p.stage = $${params.length}`; }

    let orderBy = "p.last_active DESC";
    if (sort === "title") orderBy = "p.title ASC";
    if (sort === "tasks") orderBy = "open_tasks DESC, p.last_active DESC";

    const sql = `
      SELECT p.id, p.title, p.summary, p.stage, p.last_active,
             COALESCE(t.open_tasks, 0) AS open_tasks
      FROM projects p
      LEFT JOIN (
        SELECT project_id, COUNT(*) FILTER (WHERE status NOT IN ('done','closed','completed')) AS open_tasks
        FROM project_tasks
        GROUP BY project_id
      ) t ON t.project_id = p.id
      WHERE ${where}
      ORDER BY ${orderBy}
      LIMIT ${limit};
    `;

    const { rows } = await pool.query(sql, params);
    res.json(rows);
  } catch (e) {
    console.error("GET /api/projects failed:", e);
    res.status(500).json({ error: "Failed to load projects" });
  }
});

app.post("/api/projects", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const body = req.body || {};
  const title = (body.title || "").trim();
  const summary = (body.summary || "").trim() || null;
  const stage = (body.stage || "in-progress").trim();
  if (!title) return res.status(400).json({ error: "title required" });
  try {
    const out = await pool.query(
      `INSERT INTO projects (orcid, title, summary, stage)
       VALUES ($1,$2,$3,$4)
       RETURNING id, title, summary, stage, last_active`,
      [sess.orcid, title, summary, stage]
    );
    await logActivity(sess.orcid, { scope: "project", project_id: out.rows[0].id, verb: "Created project", object: title, link: `/project.html?id=${out.rows[0].id}` });
    res.status(201).json({ ...out.rows[0], open_tasks: 0 });
  } catch (e) {
    console.error("POST /api/projects failed:", e);
    res.status(500).json({ error: "Failed to create project" });
  }
});

app.get("/api/projects/:id", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const proj = await ownedProject(sess.orcid, req.params.id);
  if (!proj) return res.status(404).json({ error: "Project not found" });
  const open_tasks = await countOpenTasks(proj.id);
  res.json({ ...proj, open_tasks });
});

// Tasks
app.get("/api/projects/:id/tasks", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const proj = await ownedProject(sess.orcid, req.params.id);
  if (!proj) return res.status(404).json({ error: "Project not found" });
  const { rows } = await pool.query(
    `SELECT id, title, status, assignee, due_at, created_at
     FROM project_tasks
     WHERE project_id=$1
     ORDER BY created_at DESC`,
    [proj.id]
  );
  res.json(rows);
});

app.post("/api/projects/:id/tasks", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const proj = await ownedProject(sess.orcid, req.params.id);
  if (!proj) return res.status(404).json({ error: "Project not found" });
  const body = req.body || {};
  const title = (body.title || "").trim();
  if (!title) return res.status(400).json({ error: "title required" });
  const status = (body.status || "open").trim();
  const assignee = (body.assignee || "").trim() || null;
  const due_at = body.due_at ? new Date(body.due_at) : null;
  try {
    const out = await pool.query(
      `INSERT INTO project_tasks (project_id, orcid, title, status, assignee, due_at)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, title, status, assignee, due_at, created_at`,
      [proj.id, sess.orcid, title, status, assignee, due_at]
    );
    await touchProject(proj.id);
    await logActivity(sess.orcid, { scope: "project", project_id: proj.id, verb: "Added task", object: title, link: `/project.html?id=${proj.id}#tasks` });
    res.status(201).json(out.rows[0]);
  } catch (e) {
    console.error("POST /api/projects/:id/tasks failed:", e);
    res.status(500).json({ error: "Failed to create task" });
  }
});

app.patch("/api/projects/:id/tasks/:taskId", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const proj = await ownedProject(sess.orcid, req.params.id);
  if (!proj) return res.status(404).json({ error: "Project not found" });
  const body = req.body || {};
  const fields = [];
  const params = [];
  if (body.status) { fields.push(`status=$${fields.length + 1}`); params.push(body.status); }
  if (body.assignee !== undefined) { fields.push(`assignee=$${fields.length + 1}`); params.push(body.assignee || null); }
  if (body.due_at !== undefined) { fields.push(`due_at=$${fields.length + 1}`); params.push(body.due_at ? new Date(body.due_at) : null); }
  if (!fields.length) return res.status(400).json({ error: "No changes" });
  params.push(proj.id, Number(req.params.taskId));
  try {
    const out = await pool.query(
      `UPDATE project_tasks SET ${fields.join(", ")}, updated_at = now()
       WHERE project_id=$${fields.length + 1} AND id=$${fields.length + 2}
       RETURNING id, title, status, assignee, due_at, created_at`,
      params
    );
    if (!out.rowCount) return res.status(404).json({ error: "Task not found" });
    await touchProject(proj.id);
    await logActivity(sess.orcid, { scope: "project", project_id: proj.id, verb: "Updated task", object: out.rows[0].title, link: `/project.html?id=${proj.id}#tasks` });
    res.json(out.rows[0]);
  } catch (e) {
    console.error("PATCH /api/projects/:id/tasks failed:", e);
    res.status(500).json({ error: "Failed to update task" });
  }
});

app.delete("/api/projects/:id/tasks/:taskId", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const proj = await ownedProject(sess.orcid, req.params.id);
  if (!proj) return res.status(404).json({ error: "Project not found" });
  const del = await pool.query(
    `DELETE FROM project_tasks WHERE project_id=$1 AND id=$2 RETURNING title`,
    [proj.id, Number(req.params.taskId)]
  );
  if (!del.rowCount) return res.status(404).json({ error: "Task not found" });
  await touchProject(proj.id);
  await logActivity(sess.orcid, { scope: "project", project_id: proj.id, verb: "Deleted task", object: del.rows[0].title, link: `/project.html?id=${proj.id}#tasks` });
  res.status(204).end();
});

// Team
app.get("/api/projects/:id/team", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const proj = await ownedProject(sess.orcid, req.params.id);
  if (!proj) return res.status(404).json({ error: "Project not found" });
  const { rows } = await pool.query(
    `SELECT id, email, role, invited_at
     FROM project_team
     WHERE project_id=$1
     ORDER BY invited_at DESC`,
    [proj.id]
  );
  const owner = await getUser(sess.orcid);
  const ownerEntry = {
    id: "owner",
    name: owner?.name || sess.orcid,
    email: owner?.links?.[0] || "",
    role: "owner"
  };
  res.json([ownerEntry, ...rows.map(r => ({ id: r.id, email: r.email, role: r.role, invited_at: r.invited_at }))]);
});

app.post("/api/projects/:id/team", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const proj = await ownedProject(sess.orcid, req.params.id);
  if (!proj) return res.status(404).json({ error: "Project not found" });
  const email = (req.body?.email || "").trim();
  const role = (req.body?.role || "collaborator").trim();
  if (!email) return res.status(400).json({ error: "email required" });
  await pool.query(
    `INSERT INTO project_team (project_id, orcid, email, role)
     VALUES ($1,$2,$3,$4)`,
    [proj.id, sess.orcid, email, role]
  );
  await logActivity(sess.orcid, { scope: "project", project_id: proj.id, verb: "Invited teammate", object: email, link: `/project.html?id=${proj.id}` });
  res.status(201).json({ ok: true });
});

// Project → materials
app.get("/api/projects/:id/materials", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const proj = await ownedProject(sess.orcid, req.params.id);
  if (!proj) return res.status(404).json({ error: "Project not found" });
  const { rows } = await pool.query(
    `SELECT id, title, type, status, updated_at
     FROM materials
     WHERE project_id=$1 AND orcid=$2
     ORDER BY updated_at DESC`,
    [proj.id, sess.orcid]
  );
  res.json(rows.map(r => ({ ...r, link: `/material.html?id=${r.id}` })));
});

/* ---------------------------
   Materials API
----------------------------*/
app.get("/api/materials", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const q = (req.query?.q || "").trim().toLowerCase();
  const type = (req.query?.type || "").trim();
  const status = (req.query?.status || "").trim();
  const limit = Math.min(Math.max(Number(req.query?.limit) || 50, 1), 200);
  try {
    const params = [sess.orcid];
    let where = "orcid = $1";
    if (q) { params.push(`%${q}%`); where += ` AND (LOWER(title) LIKE $${params.length} OR LOWER(type) LIKE $${params.length})`; }
    if (type) { params.push(type); where += ` AND type = $${params.length}`; }
    if (status) { params.push(status); where += ` AND status = $${params.length}`; }
    const { rows } = await pool.query(
      `SELECT id, title, type, status, updated_at
       FROM materials
       WHERE ${where}
       ORDER BY updated_at DESC
       LIMIT ${limit}`,
      params
    );
    res.json(rows.map(r => ({ ...r, link: `/material.html?id=${r.id}` })));
  } catch (e) {
    console.error("GET /api/materials failed:", e);
    res.status(500).json({ error: "Failed to load materials" });
  }
});

app.get("/api/materials/:id", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const mat = await ownedMaterial(sess.orcid, req.params.id);
  if (!mat) return res.status(404).json({ error: "Material not found" });
  const files = await pool.query(
    `SELECT id, name, url, size FROM material_files WHERE material_id=$1`,
    [mat.id]
  );
  let project = null;
  if (mat.project_id) {
    const p = await ownedProject(sess.orcid, mat.project_id);
    if (p) project = { id: p.id, title: p.title };
  }
  res.json({ ...mat, files: files.rows, project });
});

app.post("/api/materials", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  let fields = {}, files = [];
  try {
    const ctype = req.headers["content-type"] || "";
    if (ctype.startsWith("multipart/form-data")) {
      ({ fields, files } = await parseMultipartForm(req));
    } else {
      fields = req.body || {};
    }
    const title = (fields.title || "").trim();
    if (!title) return res.status(400).json({ error: "title required" });
    const projectId = fields.project_id ? Number(fields.project_id) : null;
    if (projectId) {
      const p = await ownedProject(sess.orcid, projectId);
      if (!p) return res.status(400).json({ error: "project not found" });
    }
    const type = (fields.type || "material").trim();
    const status = (fields.status || "draft").trim();
    const description = (fields.description || "").trim() || null;

    const created = await pool.query(
      `INSERT INTO materials (orcid, project_id, title, type, status, description)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, project_id, title, type, status, description, updated_at`,
      [sess.orcid, projectId, title, type, status, description]
    );
    const materialId = created.rows[0].id;
    const savedFiles = [];
    for (const file of files || []) {
      const saved = await saveUploadedFile(file);
      if (!saved) continue;
      savedFiles.push(saved);
      await pool.query(
        `INSERT INTO material_files (material_id, name, url, size)
         VALUES ($1,$2,$3,$4)`,
        [materialId, saved.name, saved.url, saved.size]
      );
    }
    if (projectId) await touchProject(projectId);
    await logActivity(sess.orcid, { scope: "project", project_id: projectId, verb: "Uploaded material", object: title, link: `/material.html?id=${materialId}` });
    res.status(201).json({ ...created.rows[0], files: savedFiles, link: `/material.html?id=${materialId}` });
  } catch (e) {
    console.error("POST /api/materials failed:", e);
    res.status(500).json({ error: "Failed to create material" });
  }
});

app.patch("/api/materials/:id", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const mat = await ownedMaterial(sess.orcid, req.params.id);
  if (!mat) return res.status(404).json({ error: "Material not found" });
  const body = req.body || {};
  const fields = [];
  const params = [];
  if (body.title) { fields.push(`title=$${fields.length + 1}`); params.push(body.title); }
  if (body.status) { fields.push(`status=$${fields.length + 1}`); params.push(body.status); }
  if (body.type) { fields.push(`type=$${fields.length + 1}`); params.push(body.type); }
  if (body.description !== undefined) { fields.push(`description=$${fields.length + 1}`); params.push(body.description || null); }
  if (body.project_id !== undefined) {
    const projectId = body.project_id ? Number(body.project_id) : null;
    if (projectId) {
      const p = await ownedProject(sess.orcid, projectId);
      if (!p) return res.status(400).json({ error: "project not found" });
    }
    fields.push(`project_id=$${fields.length + 1}`); params.push(projectId);
  }
  if (!fields.length) return res.status(400).json({ error: "No changes" });
  params.push(mat.id, sess.orcid);
  try {
    const out = await pool.query(
      `UPDATE materials SET ${fields.join(", ")}, updated_at = now()
       WHERE id=$${fields.length + 1} AND orcid=$${fields.length + 2}
       RETURNING id, project_id, title, type, status, description, updated_at`,
      params
    );
    await logActivity(sess.orcid, { scope: "project", project_id: out.rows[0].project_id, verb: "Updated material", object: out.rows[0].title, link: `/material.html?id=${out.rows[0].id}` });
    if (out.rows[0].project_id) await touchProject(out.rows[0].project_id);
    res.json({ ...out.rows[0] });
  } catch (e) {
    console.error("PATCH /api/materials/:id failed:", e);
    res.status(500).json({ error: "Failed to update material" });
  }
});

app.delete("/api/materials/:id", async (req, res) => {
  const sess = await requireAuth(req, res); if (!sess) return;
  const mat = await ownedMaterial(sess.orcid, req.params.id);
  if (!mat) return res.status(404).json({ error: "Material not found" });
  const files = await pool.query(`SELECT url FROM material_files WHERE material_id=$1`, [mat.id]);
  await pool.query(`DELETE FROM materials WHERE id=$1 AND orcid=$2`, [mat.id, sess.orcid]);
  for (const f of files.rows) {
    if (!f.url) continue;
    const rel = f.url.startsWith("/") ? f.url : `/${f.url}`;
    const full = path.join(staticRoot, rel);
    try { await fsp.unlink(full); } catch (e) { if (e.code !== "ENOENT") console.error("Failed to delete file", full, e); }
  }
  await logActivity(sess.orcid, { scope: "project", project_id: mat.project_id, verb: "Deleted material", object: mat.title });
  if (mat.project_id) await touchProject(mat.project_id);
  res.status(204).end();
});

/* ---------------------------
   Claims/Merges (kept as-is)
----------------------------*/
app.get("/api/claims", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  res.json(await claimsList(sess.orcid));
});

app.post("/api/claims", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  const { author_id } = req.body || {};
  if (!author_id || !/^A\d+$/.test(String(author_id))) {
    return res.status(400).json({ error: "author_id must look like A123..." });
  }
  await claimAdd(sess.orcid, String(author_id));
  res.status(201).json({ ok: true });
});

app.delete("/api/claims/:author_id", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  await claimDel(sess.orcid, String(req.params.author_id));
  res.status(204).end();
});

app.post("/api/claims/merge", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  const { primary_author_id, merged_author_id } = req.body || {};
  if (!/^A\d+$/.test(String(primary_author_id)) || !/^A\d+$/.test(String(merged_author_id))) {
    return res.status(400).json({ error: "author ids must look like A123..." });
  }
  await mergeAdd(sess.orcid, String(primary_author_id), String(merged_author_id));
  res.status(201).json({ ok: true });
});

app.delete("/api/claims/merge", async (req, res) => {
  const sess = await getSession(req);
  if (!sess) return res.status(401).json({ error: "Not signed in" });
  const { primary_author_id, merged_author_id } = req.query || {};
  if (!primary_author_id || !merged_author_id) return res.status(400).json({ error: "both ids required" });
  await mergeDel(sess.orcid, String(primary_author_id), String(merged_author_id));
  res.status(204).end();
});

/* ---------------------------
   Zotero background scheduler
----------------------------*/
const zoteroIntervalMs = Math.max(60 * 1000, Number(ZOTERO_SYNC_INTERVAL_MS) || 3600000);
const zoteroIntervalSeconds = Math.round(zoteroIntervalMs / 1000);
setInterval(async () => {
  if (!pool) return;
  try {
    const { rows } = await pool.query(
      `SELECT orcid FROM zotero_connections
       WHERE sync_enabled = TRUE
       AND (last_synced_at IS NULL OR last_synced_at < now() - ($1 * interval '1 second'))`,
      [zoteroIntervalSeconds]
    );
    for (const row of rows) {
      await syncZoteroForUser(row.orcid).catch(e =>
        console.error(`Zotero sync failed for ${row.orcid}:`, e.message)
      );
    }
  } catch (e) {
    console.error("Zotero scheduler error:", e.message);
  }
}, zoteroIntervalMs);

/* ---------------------------
   SPA fallback
----------------------------*/
// Pretty institution path -> static file with query
app.get("/institution/:id", (req, res) => {
  const instPath = path.join(staticRoot, "institute.html");
  if (fs.existsSync(instPath)) {
    res.sendFile(instPath);
  } else {
    res.redirect(`/institute.html?id=${encodeURIComponent(req.params.id)}`);
  }
});
app.get("/institute/:id", (req, res) => {
  const instPath = path.join(staticRoot, "institute.html");
  if (fs.existsSync(instPath)) {
    res.sendFile(instPath);
  } else {
    res.redirect(`/institute.html?id=${encodeURIComponent(req.params.id)}`);
  }
});

// 404 handler — bot probes and unknown paths get a clean 404, never index.html
app.use((req, res) => {
  if (isBotProbe(req.path)) {
    return res.status(404).end();
  }
  if (req.accepts("html")) {
    return res.status(404).send(
      '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/>' +
      '<meta name="viewport" content="width=device-width,initial-scale=1"/>' +
      '<title>Page not found | ScienceEcosystem</title>' +
      '<style>body{font-family:Inter,system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f8fafc;}' +
      '.box{text-align:center;max-width:380px;padding:2rem;}h1{font-size:1.2rem;margin:0 0 .5rem;}p{color:#475569;font-size:.9rem;margin:0 0 1.5rem;}' +
      'a{background:#0284c7;color:#000;padding:.6rem 1.25rem;border-radius:8px;text-decoration:none;font-weight:600;}</style>' +
      '</head><body><div class="box"><p style="font-size:2rem;margin:0 0 1rem">🔍</p>' +
      '<h1>Page not found</h1>' +
      '<p>The page you\'re looking for doesn\'t exist.</p>' +
      '<a href="/">Go to home page</a></div></body></html>'
    );
  }
  res.status(404).json({ error: "Not found" });
});

app.use((err, req, res, next) => {
  console.error("\n=== UNHANDLED ERROR ===");
  console.error("Path:", req.path);
  console.error("Error:", err);
  console.error("Stack:", err.stack);
  console.error("======================\n");
  res.status(500).send("Internal server error - check console");
});

app.listen(PORT, () => {
  const host = NODE_ENV === "production" ? "https://scienceecosystem.org" : `http://localhost:${PORT}`;
  console.log(`ScienceEcosystem server (Postgres) running at ${host}`);
});

// One line every 10 minutes in the Render log: memory and each cache's size,
// so the next out-of-memory restart shows what was growing.
setInterval(() => console.log(memoryReport()), 10 * 60 * 1000).unref();
