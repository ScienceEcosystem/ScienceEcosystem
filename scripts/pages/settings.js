// Moved out of settings.html (inline <script>) on 2026-12-23: the Content-Security-Policy
// no longer allows inline scripts. Loaded from the same spot, without defer, so it runs
// at the same moment the inline code did.
fetch("/api/me", { credentials:"include" })
  .then(function(r){ return r.ok ? r.json() : null; })
  .then(function(user){
    if (!user) window.location.href = "index.html";
  })
  .catch(function(){ window.location.href = "index.html"; });

document.addEventListener("DOMContentLoaded", function(){
  var btn = document.getElementById("logoutBtnMain");
  if (btn) btn.addEventListener("click", function(){
    fetch("/auth/logout", { method:"POST", credentials:"include" })
      .finally(function(){ window.location.href = "index.html"; });
  });
});
