(() => {
  const root = document.documentElement;

  const read = (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  const write = (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      return;
    }
  };

  const systemDark = matchMedia("(prefers-color-scheme: dark)");

  function theme() {
    const saved = root.dataset.hostTheme ?? read("orka-theme");
    if (saved === "system") return systemDark.matches ? "dark" : "light";
    return saved === "dark" || saved === "hybrid" ? saved : "light";
  }

  function apply() {
    const now = theme();
    root.dataset.a11y = read("orka-a11y") === "on" ? "on" : "off";
    root.dataset.theme = now === "dark" ? "dark" : "light";
    if (now === "hybrid") root.dataset.mode = "hybrid";
    else delete root.dataset.mode;
    root.dataset.nav = read("orka.side") === "rail" ? "rail" : "open";
    for (const b of document.querySelectorAll("[data-theme-set]")) {
      const on = b.dataset.themeSet === now;
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
    }
    for (const b of document.querySelectorAll("[data-pref]")) {
      const on = b.dataset.pref === "a11y" ? root.dataset.a11y === "on" : read("orka-theme") === "system";
      b.setAttribute("aria-checked", String(on));
    }
  }

  let notice;
  function soon(text) {
    notice?.remove();
    const box = document.createElement("div");
    box.className = "ok-pop info";
    box.setAttribute("role", "status");
    box.textContent = text;
    (document.querySelector("dialog[open]") ?? document.body).append(box);
    notice = box;
    setTimeout(() => box.remove(), 3000);
  }

  window.orkaUi = { apply };
  apply();
  systemDark.addEventListener("change", apply);
  document.addEventListener("DOMContentLoaded", apply);

  function sheet(name) {
    if (name) root.dataset.sheet = name;
    else delete root.dataset.sheet;
    document.querySelector('.tabbar [data-show="open"]')?.setAttribute("aria-expanded", String(name === "open"));
    if (!name) return;
    const foot = document.querySelector(".sidenav-foot");
    foot.tabIndex = -1;
    foot.focus();
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && root.dataset.sheet && !document.querySelector("dialog[open],:popover-open")) sheet("");
  });

  document.addEventListener("click", (e) => {
    const shown = e.target.closest("[data-show]");
    if (shown) return sheet(shown.dataset.show === root.dataset.sheet ? "" : shown.dataset.show);
    if (root.dataset.sheet && e.target.closest(".sidenav-foot :is(a,button),.tabbar a")) sheet("");
    const pressed = e.target.closest("[data-press]");
    if (pressed) return document.getElementById(pressed.dataset.press).click();
    const t = e.target.closest("[data-side],[data-theme-set],[data-pref],[data-soon],[data-open]");
    if (!t) return;
    if (t.dataset.soon) return soon(t.dataset.soon);
    if (t.dataset.open) return document.getElementById(t.dataset.open).showModal();
    if (t.dataset.themeSet) write("orka-theme", t.dataset.themeSet);
    else if (t.dataset.pref === "a11y") write("orka-a11y", root.dataset.a11y === "on" ? "off" : "on");
    else if (t.dataset.pref === "system") write("orka-theme", read("orka-theme") === "system" ? theme() : "system");
    else write("orka.side", root.dataset.nav === "rail" ? "open" : "rail");
    apply();
  });

  document.addEventListener("keydown", (e) => {
    const here = e.target.closest?.("[data-theme-set]");
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!here || !step) return;
    e.preventDefault();
    const all = [...here.parentElement.children];
    const next = all[(all.indexOf(here) + step + all.length) % all.length];
    next.click();
    next.focus();
  });
})();
