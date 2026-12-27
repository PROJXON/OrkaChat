const PING_EVERY = 25_000;
const REPLY_WITHIN = 15_000;
const MAX_WAIT = 30_000;
const LIMIT_WAIT = 30 * 60_000;
const LIMIT_SPREAD = 5 * 60_000;
const CHECK_DUE = 4001;
const ACCESS_CHANGED = 4003;

export class ApiError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export const codeOf = (err) => (err instanceof ApiError ? err.code : "unavailable");
const limitEnds = () => new Date().setUTCHours(24, 0, 0, 0);
export const limitText = () => `OrkaChat has reached its daily limit. It works again at ${new Date(limitEnds()).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`;
export const explainer = (problems, other = "That didn't work. Try again.") => (err) => (codeOf(err) === "limit_reached" ? limitText() : (problems[codeOf(err)] ?? other));

let pageUser = null;
export const actAs = (userId) => (pageUser = userId);
export const userHeader = () => (pageUser ? { "x-chat-user": pageUser } : {});

export async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { ...userHeader(), ...(body ? { "content-type": "application/json" } : {}) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(REPLY_WITHIN),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new ApiError(res.status, data?.error ?? (res.status === 429 ? "limit_reached" : "unavailable"));
  return data;
}

export function connectLive({ onStatus, onConversations, onMessages, onRead, onDevices, onKeys, onGroup, onEpoch, onSeen, onTyping, onPresence }) {
  const positions = new Map();
  const catching = new Map();
  let listing = null;
  let listAgain = false;
  let socket = null;
  let deadline = 0;
  let retryTimer = 0;
  let attempt = 0;
  let stopped = false;
  let isRoutine = false;

  function apply(id, messages) {
    if (!messages.length || stopped) return;
    positions.set(id, messages.at(-1).change_seq);
    onMessages(id, messages);
  }

  function catchUp(id) {
    const running = catching.get(id);
    if (running) {
      running.again = true;
      return running.done;
    }
    const run = { again: true };
    catching.set(id, run);
    run.done = (async () => {
      while (run.again && !stopped) {
        run.again = false;
        const page = await api(`/conversations/${id}/messages?after=${positions.get(id)}`);
        apply(id, page.messages);
        run.again ||= page.more;
      }
    })().finally(() => catching.delete(id));
    return run.done;
  }

  async function listOnce() {
    const { conversations, is_admin, status, warned, org_groups } = await api("/conversations");
    if (stopped) return;
    const behind = conversations.filter((c) => positions.get(c.id) < c.last_seq);
    for (const c of conversations) if (!positions.has(c.id)) positions.set(c.id, c.last_seq);
    onConversations(conversations, is_admin, status, warned, org_groups);
    for (const c of behind) await catchUp(c.id);
  }

  function refresh() {
    listAgain = true;
    listing ??= (async () => {
      while (listAgain && !stopped) {
        listAgain = false;
        await listOnce();
      }
    })().finally(() => {
      listing = null;
    });
    return listing;
  }

  function stop(status) {
    stopped = true;
    clearTimeout(deadline);
    clearTimeout(retryTimer);
    removeEventListener("online", hurry);
    socket?.close();
    socket = null;
    onStatus(status);
  }

  function retry(code) {
    if (code === "limit_reached") {
      onStatus("limited");
      retryTimer = setTimeout(connect, Math.min(LIMIT_WAIT, limitEnds() - Date.now()) + Math.random() * LIMIT_SPREAD);
      return;
    }
    onStatus("reconnecting");
    const wait = Math.random() * Math.min(MAX_WAIT, 1000 * 2 ** attempt++);
    retryTimer = setTimeout(connect, wait);
  }

  function failed(ws, err, routine = false) {
    if (stopped || ws !== socket) return;
    if (["signed_out", "inactive", "suspended"].includes(err?.code)) return stop(err.code);
    clearTimeout(deadline);
    socket = null;
    ws?.close();
    isRoutine = routine;
    retry(err?.code);
  }

  function refused(ws) {
    if (stopped || ws !== socket) return;
    api("/live").catch((err) => failed(ws, err));
  }

  function recheck(ws) {
    if (stopped || ws !== socket) return;
    clearTimeout(deadline);
    socket = null;
    connect();
  }

  function hurry() {
    if (!retryTimer) return;
    clearTimeout(retryTimer);
    attempt = 0;
    connect();
  }

  function beat(ws) {
    clearTimeout(deadline);
    deadline = setTimeout(() => {
      ws.send("ping");
      deadline = setTimeout(() => failed(ws), REPLY_WITHIN);
    }, PING_EVERY);
  }

  function receive(ws, event) {
    const id = event.conversation_id;
    if (event.type === "read") return onRead(id, { read_seq: event.read_seq, unread: event.unread });
    if (event.type === "seen") return onSeen(id, event);
    if (event.type === "typing") return onTyping(id, event.user_id);
    if (event.type === "presence") return onPresence(event.user_id, event.status);
    if (event.type === "devices") return onDevices();
    if (event.type === "keys") return onKeys();
    if (event.type === "alerts") return void refresh().catch((err) => failed(ws, err));
    if (event.type === "epoch") return onEpoch(id, event.epoch);
    if (event.type === "group") {
      refresh().then(
        () => onGroup(id),
        (err) => failed(ws, err),
      );
      return;
    }
    if (event.type !== "message") return;
    const at = positions.get(id);
    const next = event.message.change_seq;
    if (at === undefined) refresh().catch((err) => failed(ws, err));
    else if (next === at + 1 && !catching.has(id)) apply(id, [event.message]);
    else if (next > at) catchUp(id).catch((err) => failed(ws, err));
  }

  async function connect() {
    retryTimer = 0;
    try {
      if (!isRoutine) await refresh();
    } catch (err) {
      return failed(null, err);
    }
    if (stopped) return;
    const ws = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/live`);
    socket = ws;
    deadline = setTimeout(() => failed(ws), REPLY_WITHIN);
    let opened = false;
    ws.onclose = ({ code }) => {
      if (code === ACCESS_CHANGED) recheck(ws);
      else if (opened) failed(ws, null, code === CHECK_DUE);
      else refused(ws);
    };
    ws.onmessage = ({ data }) => {
      if (stopped || ws !== socket) return;
      if (data === "pong") beat(ws);
      else receive(ws, JSON.parse(data));
    };
    ws.onopen = async () => {
      opened = true;
      if (stopped || ws !== socket) return;
      beat(ws);
      try {
        await refresh();
      } catch (err) {
        return failed(ws, err);
      }
      if (stopped || ws !== socket) return;
      attempt = 0;
      onStatus("online", isRoutine);
      isRoutine = false;
    };
  }

  addEventListener("online", hurry);
  onStatus("connecting");
  connect();

  return {
    refresh,
    track(id, seq) {
      if (!positions.has(id)) positions.set(id, seq);
    },
    forget: (id) => positions.delete(id),
    stop: () => stop("stopped"),
  };
}
