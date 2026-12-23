// Moved out of reset-sw.html (inline <script>) on 2026-12-23: the Content-Security-Policy
// no longer allows inline scripts. Loaded from the same spot, without defer, so it runs
// at the same moment the inline code did.
(async function() {
  const s = document.getElementById('status');
  try {
    // 1. Unregister all service workers
    const regs = await navigator.serviceWorker.getRegistrations();
    for (const r of regs) await r.unregister();

    // 2. Delete all caches
    const keys = await caches.keys();
    for (const k of keys) await caches.delete(k);

    s.innerHTML = '✅ Done! <strong>' + regs.length + '</strong> service worker(s) removed, <strong>' + keys.length + '</strong> cache(s) cleared.<br><br><a href="research-tools.html" style="background:#0284c7;color:#000;padding:.6rem 1.2rem;border-radius:8px;text-decoration:none;font-weight:600;">Open Tools page →</a>';
  } catch(e) {
    s.textContent = 'Error: ' + e.message;
  }
})();
