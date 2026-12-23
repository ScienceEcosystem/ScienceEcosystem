// Moved out of topic.html (inline <script>) on 2026-12-23: the Content-Security-Policy
// no longer allows inline scripts. Loaded from the same spot, without defer, so it runs
// at the same moment the inline code did.
document.getElementById('year').textContent = new Date().getFullYear();
