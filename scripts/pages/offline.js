// Moved out of offline.html (inline <script>) on 2026-12-23: the Content-Security-Policy
// no longer allows inline scripts. Loaded from the same spot, without defer, so it runs
// at the same moment the inline code did.
// Check if back online and auto-reload
window.addEventListener("online", () => {
  document.getElementById("status").textContent = "Connection restored — reloading…";
  setTimeout(() => location.reload(), 800);
});
window.addEventListener("offline", () => {
  document.getElementById("status").textContent = "Still offline.";
});
document.getElementById("status").textContent = navigator.onLine
  ? "Connection available — try reloading."
  : "No connection detected.";

document.getElementById("retryBtn").addEventListener("click", (e) => { e.preventDefault(); location.reload(); });
