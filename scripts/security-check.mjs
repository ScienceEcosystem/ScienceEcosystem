#!/usr/bin/env node
// Live security check: run after every deploy (npm run security-check) and
// daily by .github/workflows/security-check.yml. Exits 1 when anything fails.
//
// What it guards against, from real incidents:
// - 2026-12-23: a Cloudflare cache rule made logged-in answers (/api/me,
//   /api/library/full) cacheable, and they were served to other visitors.
//   Private routes are requested WITH a cookie (the logged-in shape) and must
//   never come from the cache and must say "private, no-store".
// - 2026-12-23: the project folder was served as static files (server code,
//   CLAUDE.md, node_modules). Those paths must 404.
// - 2026-12-23: /api/pdf/proxy passed web pages through as-is (script on our
//   origin) and could reach private addresses.
//
// Usage: node scripts/security-check.mjs [https://scienceecosystem.org]

import http from "node:http";
import https from "node:https";

const BASE = (process.argv[2] || process.env.SITE_URL || "https://scienceecosystem.org").replace(/\/$/, "");
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const COOKIE = "csrf_token=securitycheck; sid=securitycheck";

const failures = [];
const ok = [];
function check(cond, label) { (cond ? ok : failures).push(label); }

// node:http(s) rather than fetch(): fetch won't send a Host header, which a
// local production-mode server needs (it redirects other hosts to the site).
function get(path, { cookie = true, method = "GET", body = false } = {}) {
  const headers = { "User-Agent": UA };
  if (cookie) headers.Cookie = COOKIE;
  if (/^http:\/\/(localhost|127\.0\.0\.1)/.test(BASE)) { headers["X-Forwarded-Proto"] = "https"; headers.Host = "scienceecosystem.org"; }
  const url = new URL(BASE + path);
  const lib = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.request(url, { method, headers, timeout: 30000 }, (res) => {
      const chunks = [];
      if (body) res.on("data", (c) => chunks.push(c)); else res.resume();
      res.on("end", () => resolve({ status: res.statusCode, text: () => Buffer.concat(chunks).toString("utf8"),
        headers: { get: (n) => {
        const v = res.headers[n.toLowerCase()]; return v == null ? null : [].concat(v).join(", "); } } }));
    });
    req.on("timeout", () => req.destroy(new Error("timeout " + path)));
    req.on("error", reject);
    req.end();
  });
}

const FROM_CACHE = /^(HIT|STALE|REVALIDATED|UPDATING)$/i;

// 1. Private answers: never cached, always private/no-store. Asked twice,
//    so a cacheable answer would show up as HIT the second time.
const PRIVATE = [
  "/api/me", "/api/library", "/api/library/full", "/api/collections",
  "/api/tokens", "/api/saved-searches", "/api/follows", "/api/notes",
  "/api/settings/library-access", "/api/screening", "/api/projects",
  "/api/paper/oa?doi=10.1038/nature12373",
];
for (const p of PRIVATE) {
  let last;
  for (let i = 0; i < 2; i++) last = await get(p);
  const cf = last.headers.get("cf-cache-status") || "";
  const cc = last.headers.get("cache-control") || "";
  check(!FROM_CACHE.test(cf), `${p} not served from cache (cf-cache-status ${cf || "none"})`);
  check(/private/.test(cc) && /no-store/.test(cc), `${p} says private, no-store (got "${cc}")`);
}

// 2. Pages: may be cached by browsers for revalidation only, never by Cloudflare.
for (const p of ["/", "/library.html", "/user-profile.html", "/settings.html", "/paper.html?id=W3103727569"]) {
  let last;
  for (let i = 0; i < 2; i++) last = await get(p);
  const cf = last.headers.get("cf-cache-status") || "";
  check(!FROM_CACHE.test(cf), `page ${p} not served from cache (cf-cache-status ${cf || "none"})`);
}

// 3. Project files that are not part of the website.
for (const p of ["/server/index.js", "/routes/paper.js", "/CLAUDE.md", "/README.md", "/package.json",
                 "/package-lock.json", "/node_modules/pg/package.json", "/migrations/", "/.env",
                 "/.git/config", "/db.js", "/server.js", "/business_plan/", "/uploads/"]) {
  const r = await get(p, { cookie: false });
  check(r.status === 404, `${p} is not public (HTTP ${r.status})`);
}

// 4. PDF proxy: no private addresses, no web pages passed through.
{
  const local = await get("/api/pdf/proxy?url=" + encodeURIComponent("http://127.0.0.1:5173/api/me"), { cookie: false });
  check(local.status === 400, `pdf proxy refuses 127.0.0.1 (HTTP ${local.status})`);
  const meta = await get("/api/pdf/proxy?url=" + encodeURIComponent("http://169.254.169.254/latest/meta-data/"), { cookie: false });
  check(meta.status === 400, `pdf proxy refuses 169.254.169.254 (HTTP ${meta.status})`);
  const html = await get("/api/pdf/proxy?url=" + encodeURIComponent("https://example.com/"), { cookie: false });
  check(html.status === 415 && !/text\/html/i.test(html.headers.get("content-type") || ""),
        `pdf proxy refuses a web page (HTTP ${html.status}, ${html.headers.get("content-type")})`);
}

// 5. Admin-only and security headers.
{
  const r = await get("/api/journal/integrity/clear-cache");
  check(r.status === 401 || r.status === 403, `clear-cache needs admin (HTTP ${r.status})`);
  const admin = await get("/api/admin/stats");
  check(admin.status === 401 || admin.status === 403, `admin stats need admin (HTTP ${admin.status})`);
  const home = await get("/", { cookie: false });
  const h = (n) => home.headers.get(n) || "";
  check(/max-age=\d+/.test(h("strict-transport-security")), "Strict-Transport-Security set");
  check(/default-src/.test(h("content-security-policy")), "Content-Security-Policy set");
  // Strict script policy (2026-12-23): no inline scripts, and no script hosts
  // where anyone can publish files (a whole CDN, *.github.io).
  const csp = h("content-security-policy");
  const scriptSrc = (csp.match(/script-src([^;]*)/) || ["", ""])[1];
  check(scriptSrc && !/'unsafe-inline'|'unsafe-eval'/.test(scriptSrc), "CSP script-src has no 'unsafe-inline' / 'unsafe-eval'");
  check(scriptSrc && !/\*|cdn\.jsdelivr\.net(\s|$)|cdn\.jsdelivr\.net\/(\s|$)|github\.io/.test(scriptSrc), "CSP script-src lists no wildcard or open-publishing hosts");
  check(/base-uri 'self'(;|$)/.test(csp) && /frame-ancestors 'self'/.test(csp) && /object-src 'none'/.test(csp), "CSP base-uri / frame-ancestors / object-src locked");
}

// 5b. Pages carry no inline code (it would be blocked by the CSP above, so
// any found here is a broken button as well as a weaker page).
{
  const pages = ["/", "/search.html?q=test", "/paper.html?id=W3103727569", "/topic.html?id=Insulin",
    "/library.html", "/pdf-viewer.html", "/living-paper.html", "/research-tools.html", "/settings-profile.html",
    "/profile.html", "/admin.html", "/offline.html"];
  for (const p of pages) {
    const r = await get(p, { cookie: false, body: true });
    const body = r.text();
    const inline = [...body.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
      .filter(m => !/\bsrc=/.test(m[1]) && !/application\/(ld\+)?json/.test(m[1]) && m[2].trim()).length;
    const handlers = (body.match(/<[a-z][^>]*\son[a-z]+\s*=\s*["']/gi) || []).length;
    const jsUrls = (body.match(/(href|src|action)\s*=\s*["']\s*javascript:/gi) || []).length;
    check(r.status === 200 && !inline && !handlers && !jsUrls,
          `${p.split("?")[0]} has no inline scripts/handlers (HTTP ${r.status}, ${inline} scripts, ${handlers} on*=, ${jsUrls} javascript:)`);
  }
}
{
  const home = await get("/", { cookie: false });
  const h = (n) => home.headers.get(n) || "";
  check(h("x-content-type-options") === "nosniff", "X-Content-Type-Options nosniff");
  check(/SAMEORIGIN|DENY/i.test(h("x-frame-options")), "X-Frame-Options set");
  check(!h("x-powered-by"), "no X-Powered-By banner");
  const sc = home.headers.get("set-cookie") || "";
  check(!sc || /Secure/i.test(sc), "cookies are Secure");
}

// 6. Shared files are still cached (so the bandwidth fix keeps working).
{
  let last;
  for (let i = 0; i < 3; i++) last = await get("/api/openalex/works/W3103727569", { cookie: false });
  const cf = last.headers.get("cf-cache-status") || "";
  if (BASE.includes("scienceecosystem.org")) check(/HIT/i.test(cf), `public OpenAlex data is cached (cf-cache-status ${cf || "none"})`);
}

console.log(`Security check of ${BASE}: ${ok.length} passed, ${failures.length} failed`);
for (const f of failures) console.log("  FAIL  " + f);
if (process.argv.includes("-v")) for (const o of ok) console.log("  ok    " + o);
process.exit(failures.length ? 1 : 0);
