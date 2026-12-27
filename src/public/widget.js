(() => {
  const script = document.currentScript;
  if (!script || window.orkaChat) return;
  window.orkaChat = true;

  const home = new URL(script.src).origin;
  const passUrl = script.dataset.pass;
  const root = document.documentElement;
  const phone = matchMedia("(max-width: 480px)");
  const small = matchMedia("(max-width: 760px)");
  const wide = matchMedia("(min-width: 1000px)");
  const KEY = "orka.chat";
  const WINDOWS_KEY = "orka.chat.windows";
  const ID = /^[0-9a-f-]{36}$/;
  const DOCK = 340;
  const DOCK_MINI = 288;
  const WINDOW = 320;
  const WINDOW_MINI = 220;
  const BAR = 48;
  const CIRCLE = 56;
  const GAP = 12;
  const EDGE = 20;
  const RAIL = 80;
  const ROUND = 14;
  const MAX_WINDOWS = 8;
  let box = null;
  let shades = null;
  let frame = null;
  let state = "";
  let windows = [];
  let ready = false;
  let started = false;
  let opener = null;

  const theme = () => (root.dataset.mode === "hybrid" ? "hybrid" : root.dataset.theme === "dark" ? "dark" : "light");

  const saved = (key) => {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  };
  const save = () => {
    try {
      sessionStorage.setItem(KEY, state);
      sessionStorage.setItem(WINDOWS_KEY, JSON.stringify(windows));
    } catch {
      return;
    }
  };
  const savedWindows = () => {
    try {
      return JSON.parse(saved(WINDOWS_KEY) ?? "[]")
        .filter((w) => ID.test(w?.id))
        .map((w) => ({ id: w.id, mini: w.mini === true }));
    } catch {
      return [];
    }
  };

  let aria = window.orkaAria ? saved("orka.aria") : "";

  const beside = () => (aria === "open" && wide.matches ? 440 : aria === "mini" ? 88 : EDGE);
  const isSingle = () => root.clientWidth < beside() + DOCK + GAP + WINDOW + EDGE;

  function layout() {
    const side = beside();
    const width = root.clientWidth;
    const open = state === "open";
    const shown = started && (aria !== "open" || wide.matches) ? windows : [];
    const most = width - 88 - EDGE;
    if (isSingle()) {
      const top = shown.find((w) => !w.mini);
      const big = open || !!top;
      const full = big && phone.matches;
      if (!big && small.matches) return { side, full, round: true, dock: { right: 0, width: CIRCLE, mini: true }, windows: [] };
      const panel = { right: 0, width: full ? width : big ? Math.min(DOCK, most) : Math.min(DOCK_MINI, width - side - RAIL), mini: !big };
      return { side: full ? 0 : side, full, dock: top ? null : panel, windows: top ? [{ ...panel, id: top.id }] : [] };
    }
    const dock = { right: 0, width: open ? DOCK : DOCK_MINI, mini: !open };
    const placed = [];
    let right = dock.width + GAP;
    for (const { id, mini } of shown) {
      const size = mini ? WINDOW_MINI : WINDOW;
      if (side + right + size + EDGE > width) continue;
      placed.push({ id, mini, right, width: size });
      right += size + GAP;
    }
    return { side, full: false, dock, windows: placed };
  }

  function outline(panels, width, height, tall) {
    return panels
      .map((p) => {
        const left = width - p.right - p.width;
        const end = left + p.width;
        const top = height - (p.mini ? BAR : tall);
        return `M${left} ${height}V${top + ROUND}A${ROUND} ${ROUND} 0 0 1 ${left + ROUND} ${top}H${end - ROUND}A${ROUND} ${ROUND} 0 0 1 ${end} ${top + ROUND}V${height}Z`;
      })
      .join("");
  }

  function place() {
    if (!box) return;
    const { side, full, round, dock, windows: placed } = layout();
    const panels = dock ? [dock, ...placed] : placed;
    const big = panels.some((p) => !p.mini);
    const tall = Math.min(560, innerHeight - 72);
    const width = Math.max(...panels.map((p) => p.right + p.width));
    const low = round ? CIRCLE : BAR;
    const height = big ? tall : low;
    Object.assign(box.style, {
      display: state ? "block" : "none",
      position: "fixed",
      top: "auto",
      left: "auto",
      right: `${side}px`,
      bottom: full ? "0" : round ? `calc(${EDGE}px + var(--orka-tabbar, 0px))` : "var(--orka-tabbar, 0px)",
      width: full ? "100%" : `${width}px`,
      height: full ? "100dvh" : `${height}px`,
      pointerEvents: "none",
      zIndex: big && aria !== "open" ? "2147483001" : "2147482999",
    });
    Object.assign(frame.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      maxWidth: "none",
      border: "0",
      pointerEvents: "auto",
      clipPath: full ? "none" : round ? "circle(50%)" : `path("${outline(panels, width, height, tall)}")`,
    });
    shades.replaceChildren(
      ...(full ? [] : panels).map((p) => {
        const shade = document.createElement("div");
        Object.assign(shade.style, {
          position: "absolute",
          right: `${p.right}px`,
          bottom: "0",
          width: `${p.width}px`,
          height: `${p.mini ? low : tall}px`,
          borderRadius: round ? "50%" : `${ROUND}px ${ROUND}px 0 0`,
          boxShadow: "0 0 0 1px rgba(13,36,64,.12), 0 12px 36px -12px rgba(13,36,64,.45)",
        });
        return shade;
      }),
    );
  }

  function tell() {
    if (!frame) return;
    const { full, dock, windows: placed } = layout();
    const sized = (p) => ({ ...p, right: `${p.right}px`, width: full ? "100%" : `${p.width}px` });
    frame.contentWindow?.postMessage({ orkaChat: { theme: theme(), dock: dock && sized(dock), windows: placed.map(sized) } }, home);
  }

  function refresh() {
    place();
    tell();
  }

  function setWindows(next) {
    windows = next.slice(0, MAX_WINDOWS);
    save();
    refresh();
  }

  const shelved = () => windows.map((w) => ({ ...w, mini: true }));

  function openWindow(id) {
    if (!ID.test(id)) return;
    const next = { id, mini: false };
    const others = windows.filter((w) => w.id !== id);
    if (others.length < windows.length) {
      windows = windows.map((w) => (w.id === id ? next : w));
      if (layout().windows.some((w) => w.id === id)) return setWindows(windows);
    }
    setWindows([next, ...others]);
  }

  const shelveWindow = (id) => setWindows(isSingle() ? shelved() : windows.map((w) => (w.id === id ? { ...w, mini: true } : w)));
  const closeWindow = (id) => setWindows((isSingle() ? shelved() : windows).filter((w) => w.id !== id));

  const announce = () => document.dispatchEvent(new CustomEvent("orka-widget", { detail: { name: "chat", state } }));

  function build() {
    const query = new URLSearchParams({ origin: location.origin, theme: theme() });
    if (state !== "open") query.set("mini", "1");
    frame = document.createElement("iframe");
    frame.title = "Team chat";
    frame.allow = "autoplay";
    frame.src = `${home}/widget?${query}`;
    shades = document.createElement("div");
    box = document.createElement("div");
    box.append(shades, frame);
    place();
    document.body.append(box);
  }

  function showUnread(count) {
    for (const button of document.querySelectorAll("[data-chat-open]")) {
      if (count) button.dataset.chatUnread = count > 99 ? "99+" : String(count);
      else delete button.dataset.chatUnread;
    }
    document.dispatchEvent(new CustomEvent("orka-chat-unread", { detail: { count } }));
  }

  function forget() {
    showUnread(0);
    box = null;
    shades = null;
    frame = null;
    ready = false;
    started = false;
    windows = [];
  }

  function set(next) {
    state = next;
    if (!next) windows = [];
    if (!next && !ready) {
      box?.remove();
      forget();
    } else if (frame) refresh();
    else build();
    save();
    announce();
  }

  async function sendPass() {
    const target = frame.contentWindow;
    let pass = "";
    try {
      if (script.getPass) pass = await script.getPass();
      else {
        const res = passUrl && (await fetch(passUrl, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: "{}" }));
        if (res?.ok) pass = (await res.json()).pass;
      }
    } catch {
      pass = "";
    }
    target?.postMessage({ orkaChat: { pass } }, home);
  }

  function signOut() {
    const old = box;
    const from = frame?.contentWindow;
    forget();
    state = "";
    save();
    announce();
    if (!from) return;
    old.style.display = "none";
    const done = (e) => {
      if (e && (e.source !== from || e.origin !== home || e.data?.orkaChat !== "signed-out")) return;
      removeEventListener("message", done);
      old.remove();
    };
    addEventListener("message", done);
    setTimeout(done, 3000);
    from.postMessage({ orkaChat: "sign-out" }, home);
  }

  addEventListener("message", (e) => {
    if (!frame || e.source !== frame.contentWindow || e.origin !== home) return;
    const message = e.data?.orkaChat;
    if (message === "ready") {
      ready = true;
      started = false;
      refresh();
    } else if (message === "started") {
      started = true;
      refresh();
    } else if (message?.open) {
      if (!state) set("mini");
      openWindow(message.open);
    } else if (Number.isSafeInteger(message?.unread)) showUnread(message.unread);
    else if (message?.mini) shelveWindow(message.mini);
    else if (message?.close) closeWindow(message.close);
    else if (message === "pass") void sendPass();
    else if (message === "open" || message === "mini") set(message);
    else if (message === "close") {
      set("");
      if (opener?.isConnected) opener.focus();
    }
  });

  document.addEventListener("click", (e) => {
    const button = e.target.closest?.("[data-chat-open]");
    if (!button) return;
    e.preventDefault();
    opener = button;
    const covered = !!frame && !layout().dock;
    if (covered) windows = shelved();
    if (state === "open" && !covered) return set(ready ? "mini" : "");
    set("open");
    frame.focus();
  });

  document.addEventListener("orka-widget", ({ detail }) => {
    if (detail?.name !== "aria") return;
    aria = detail.state;
    if (aria === "open" && !wide.matches && windows.length) setWindows(shelved());
    if (aria === "open" && state === "open") set("mini");
    else refresh();
  });

  document.addEventListener("orka-chat-close", () => frame && signOut());

  new MutationObserver(tell).observe(root, { attributes: true, attributeFilter: ["data-theme", "data-mode"] });
  addEventListener("resize", refresh);

  const resume = () => {
    if (frame) return;
    const before = saved(KEY);
    if (before === "open" || before === "mini") {
      windows = savedWindows();
      return set(before);
    }
    const connect = () => frame || build();
    if (document.readyState === "complete") connect();
    else addEventListener("load", connect, { once: true });
  };
  document.addEventListener("orka-chat-start", resume);
  if (document.body) resume();
  else document.addEventListener("DOMContentLoaded", resume);
})();
