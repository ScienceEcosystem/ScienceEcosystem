// Image fallbacks without inline onerror="" handlers (the Content-Security-
// Policy forbids inline script). Load in <head>, without defer, so the
// listener is there before any image can fail.
//   <img data-fallback="hide">    hidden when it fails to load
//   <img data-fallback="letter">  replaced by a coloured first letter of the
//                                 surrounding label (tool-finder favicons,
//                                 often blocked by privacy browsers)
(function () {
  function letterFor(img) {
    var label = img.parentElement ? img.parentElement.textContent.trim() : "?";
    var span = document.createElement("span");
    span.textContent = label.charAt(0).toUpperCase() || "?";
    span.setAttribute("aria-hidden", "true");
    span.style.cssText = "display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:3px;background:#0284c7;color:#000;font-size:10px;font-weight:700;line-height:1;flex-shrink:0;";
    img.replaceWith(span);
  }
  function apply(img) {
    var mode = img.getAttribute("data-fallback");
    if (mode === "hide") img.style.display = "none";
    else if (mode === "letter") letterFor(img);
  }
  document.addEventListener("error", function (e) {
    var t = e.target;
    if (t && t.tagName === "IMG" && t.hasAttribute("data-fallback")) apply(t);
  }, true);
  // Anything that failed before this ran (shouldn't happen from <head>).
  document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll("img[data-fallback]").forEach(function (img) {
      if (img.complete && img.naturalWidth === 0 && img.getAttribute("src")) apply(img);
    });
  });
  window.SEImgFallback = apply;
})();
