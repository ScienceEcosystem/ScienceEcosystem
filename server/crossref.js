// server/crossref.js — every server-side Crossref request goes through here.
//
// Crossref refuses concurrent requests from one client: firing 5 at once
// returned 1×200 and 4×429 (tested 2026-12-12). So requests are queued
// process-wide, one in flight at a time, and a 429/503 is retried after the
// Retry-After it sends (or a short backoff). Used by cite.js (CSL lookups)
// and refcheck.js (the reference checker).

const MAILTO = process.env.OPENALEX_MAILTO || "info@scienceecosystem.org";
const MAX_RETRIES = 3;

let chain = Promise.resolve();

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function attempt(url, timeoutMs) {
  for (let i = 0; ; i++) {
    const r = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": `ScienceEcosystem (https://scienceecosystem.org; mailto:${MAILTO})` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if ((r.status === 429 || r.status === 503) && i < MAX_RETRIES) {
      const wait = Math.min(5000, (Number(r.headers.get("retry-after")) || 0) * 1000 || 400 * 2 ** i);
      await sleep(wait);
      continue;
    }
    return r;
  }
}

// Same contract as fetch(): resolves to the Response (any status), rejects on
// network error/timeout. `mailto` is added if missing.
export function crossrefFetch(url, { timeoutMs = 10000 } = {}) {
  const u = new URL(url);
  if (!u.searchParams.has("mailto")) u.searchParams.set("mailto", MAILTO);
  const run = chain.then(() => attempt(u.toString(), timeoutMs));
  chain = run.catch(() => {}); // a failure doesn't block the queue
  return run;
}
