// Fetching a URL a visitor gave us (PDF proxy, PDF data lookup, citation
// style URL, "save web page") must never reach the server's own network:
// localhost, Render's private network, cloud metadata addresses. Every
// connection, every redirect hop included, resolves through safeLookup,
// which refuses loopback / private / link-local / multicast addresses.
import fetch from "node-fetch";
import dns from "dns";
import net from "net";
import http from "http";
import https from "https";

export function isPrivateAddress(ip) {
  if (!ip) return true;
  if (ip.includes(":")) {
    const l = ip.toLowerCase();
    if (l === "::1" || l === "::" || l.startsWith("fe80") || l.startsWith("fc") || l.startsWith("fd")) return true;
    const m = l.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return m ? isPrivateAddress(m[1]) : false;
  }
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some(n => !Number.isInteger(n))) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) ||
    a >= 224;
}

export function safeLookup(hostname, options, cb) {
  dns.lookup(hostname, { all: true, verbatim: true }, (err, addrs) => {
    if (err) return cb(err);
    const ok = (addrs || []).filter(a => !isPrivateAddress(a.address));
    if (!ok.length) return cb(new Error("Blocked address"));
    if (options && options.all) return cb(null, ok);
    cb(null, ok[0].address, ok[0].family);
  });
}

export const safeHttpAgent = new http.Agent({ lookup: safeLookup });
export const safeHttpsAgent = new https.Agent({ lookup: safeLookup });

// A public http(s) URL without user:password, or null.
export function publicUrl(raw, base) {
  let u;
  try { u = new URL(String(raw || "").trim(), base); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  // IP literals never go through the DNS lookup, so check them here.
  if (net.isIP(host) && isPrivateAddress(host)) return null;
  if (/^localhost$|\.localhost$|\.internal$|\.local$/i.test(host)) return null;
  return u;
}

// fetch() for visitor-supplied URLs: follows up to maxHops redirects by hand
// so every hop is checked. Throws "Blocked URL" for anything not public.
export async function safeFetch(raw, opts = {}, maxHops = 5) {
  let url = publicUrl(raw);
  if (!url) throw new Error("Blocked URL");
  for (let hop = 0; hop <= maxHops; hop++) {
    const r = await fetch(url.href, {
      ...opts,
      redirect: "manual",
      agent: url.protocol === "https:" ? safeHttpsAgent : safeHttpAgent,
    });
    const loc = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null;
    if (!loc) return r;
    const next = publicUrl(loc, url);
    if (!next) throw new Error("Blocked URL");
    url = next;
  }
  throw new Error("Too many redirects");
}
