const KEY = "orka.aria";
const LEAVE_WAIT_MS = 1500;

const root = document.documentElement;

const theme = () => (root.dataset.mode === "hybrid" ? "hybrid" : root.dataset.theme);

async function askPass() {
  try {
    const res = await fetch("/auth/aria-pass", { method: "POST" });
    if (res.status === 401) location.assign("/auth/step-up/return");
    return res.ok ? (await res.json()).pass : "";
  } catch {
    return "";
  }
}

export function ariaPanel(button) {
  const home = button.dataset.ariaUrl;
  if (!home) return { leave: async () => {} };
  let frame = null;
  let state = "";
  let ready = false;
  let left = null;

  const send = (message) => frame?.contentWindow?.postMessage({ orkaAria: message }, home);
  const tell = () => ready && send({ mini: state === "mini", theme: theme() });

  function set(next) {
    state = next;
    sessionStorage.setItem(KEY, state);
    if (state) root.dataset.aria = state;
    else delete root.dataset.aria;
    if (!state) {
      frame?.remove();
      frame = null;
      ready = false;
    } else if (frame) tell();
    else {
      const query = new URLSearchParams({ app: "orkachat", theme: theme() });
      if (state === "mini") query.set("mini", "1");
      frame = document.createElement("iframe");
      frame.className = "aria-frame";
      frame.title = "Aria";
      frame.src = `${home}/widget?${query}`;
      document.body.append(frame);
    }
  }

  addEventListener("message", async (e) => {
    if (!frame || e.source !== frame.contentWindow || e.origin !== home) return;
    const message = e.data?.orkaAria;
    if (message === "ready") {
      ready = true;
      tell();
    } else if (message === "pass") {
      const target = frame.contentWindow;
      const pass = await askPass();
      target?.postMessage({ orkaAria: { pass } }, home);
    } else if (message === "open") set("open");
    else if (message === "mini" || message === "close") {
      set(message === "mini" ? "mini" : "");
      button.focus();
    } else if (message === "signed-out") left?.();
  });

  button.addEventListener("click", () => {
    if (state === "open") return set(ready ? "mini" : "");
    set("open");
    frame.focus();
  });

  new MutationObserver(tell).observe(root, { attributes: true, attributeFilter: ["data-theme", "data-mode"] });

  const before = sessionStorage.getItem(KEY);
  if (before === "open" || before === "mini") set(before);

  return {
    async leave() {
      if (frame) {
        await new Promise((resolve) => {
          left = resolve;
          setTimeout(resolve, LEAVE_WAIT_MS);
          send("sign-out");
        });
      }
      set("");
    },
  };
}
