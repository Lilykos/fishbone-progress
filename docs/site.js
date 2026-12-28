// The site's one script, loaded in <head> so the theme is right before the first paint.
// It applies a remembered theme, wires the theme toggle and the phone menu, and marks
// the guide's current section in its table of contents. Every page works without it:
// the system theme applies and the menu's links simply stay visible.
(function () {
  var root = document.documentElement;
  root.classList.add("js");
  // Storage can be refused (a private window); then the system decides.
  try {
    var saved = localStorage.getItem("theme");
    if (saved === "light" || saved === "dark") root.dataset.theme = saved;
  } catch (e) {}

  document.addEventListener("DOMContentLoaded", function () {
    var toggle = document.querySelector(".toggle");
    if (toggle) toggle.addEventListener("click", function () {
      var current = root.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
      var next = current === "dark" ? "light" : "dark";
      root.dataset.theme = next;
      try { localStorage.setItem("theme", next); } catch (e) {}
    });

    var head = document.querySelector(".site-head");
    var menu = document.querySelector(".menu-button");
    if (head && menu) {
      var setOpen = function (open) {
        head.classList.toggle("open", open);
        menu.setAttribute("aria-expanded", String(open));
      };
      menu.addEventListener("click", function () { setOpen(!head.classList.contains("open")); });
      head.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && head.classList.contains("open")) { setOpen(false); menu.focus(); }
      });
      // A link followed on the same page closes the menu behind it.
      head.querySelectorAll(".site-nav a").forEach(function (link) { link.addEventListener("click", function () { setOpen(false); }); });
    }

    // Leave the command and prompt selectable when clipboard access is unavailable.
    if (navigator.clipboard && navigator.clipboard.writeText) {
      document.querySelectorAll("[data-copy]").forEach(function (source) {
        var copy = document.createElement("button");
        var label = "Copy " + source.dataset.copy;
        var timer;
        copy.type = "button";
        copy.className = "copy";
        copy.textContent = label;
        copy.setAttribute("aria-live", "polite");
        copy.addEventListener("click", async function () {
          try {
            await navigator.clipboard.writeText(source.textContent.trim());
            copy.textContent = "Copied";
          } catch (e) {
            copy.textContent = "Select the text above to copy it";
          }
          clearTimeout(timer);
          timer = setTimeout(function () { copy.textContent = label; }, 2500);
        });
        source.after(copy);
      });
    }

    // The guide: the phone's table of contents closes once a section is chosen, and the
    // wide one marks the section being read.
    var phone = document.querySelector(".toc-phone");
    if (phone) phone.querySelectorAll("a").forEach(function (link) { link.addEventListener("click", function () { phone.open = false; }); });
    var links = document.querySelectorAll(".toc-wide a");
    if (!links.length || !("IntersectionObserver" in window)) return;
    var byId = {};
    links.forEach(function (link) { byId[link.getAttribute("href").slice(1)] = link; });
    var mark = function (id) {
      links.forEach(function (link) { link.classList.remove("here"); link.removeAttribute("aria-current"); });
      if (byId[id]) { byId[id].classList.add("here"); byId[id].setAttribute("aria-current", "location"); }
    };
    var seen = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) { if (entry.isIntersecting) mark(entry.target.id); });
    }, { rootMargin: "0px 0px -70% 0px" });
    Object.keys(byId).forEach(function (id) { var section = document.getElementById(id); if (section) seen.observe(section); });
  });
})();
