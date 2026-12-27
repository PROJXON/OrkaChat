(() => {
  const KINDS = {
    bug: {
      tab: "Bug", tile: "Something's broken", tileHint: "Tell us what happened; we'll fix it.", icon: "bug", tone: "purple", send: "Send",
      title: "What happened", hint: "So the team can see it too", followUp: true,
      fields: [
        { key: "Doing", label: "What were you doing?", req: true, ph: "Sending a message to my team" },
        { key: "Happened", label: "What happened?", req: true, long: true, ph: "The message stayed on Sending and then nothing." },
        { key: "Expected", label: "What did you expect?", req: true, ph: "The message is sent" },
      ],
      groups: [{ title: "How bad is it", hint: "Saved as High, Medium or Low", chips: [{ label: "Blocks my work" }, { label: "Slows me down" }, { label: "Small thing" }], on: ["Slows me down"], max: 1 }],
    },
    idea: {
      tab: "Idea", tile: "It could be better", tileHint: "Share an idea and who it helps.", icon: "rocket", tone: "gold", send: "Send",
      title: "The idea", hint: "What would make this better", followUp: true,
      fields: [
        { key: "Idea", label: "Your idea", req: true, long: true, ph: "Let me pin a chat to the top of the list." },
        { key: "Problem", label: "What problem does it solve?", req: true, ph: "The chats I use every day are buried" },
        { key: "Benefits", label: "Who benefits?", ph: "Everyone in a lot of chats" },
      ],
      groups: [],
    },
    praise: {
      tab: "Praise", tile: "Something worked well", tileHint: "Say what to keep, and who to thank.", icon: "verified", tone: "green", send: "Send",
      title: "What worked", hint: "Say what to keep doing", followUp: true,
      fields: [
        { key: "Worked", label: "What worked?", req: true, long: true, ph: "Search found an old message right away." },
        { key: "Thank", label: "Who should we thank?" },
      ],
      groups: [],
    },
    ask: {
      tab: "Request feedback", tile: "Request feedback", tileHint: "A short brief, your stage and the lens you need.", icon: "comment", tone: "blue", send: "Send request",
      title: "Your work", hint: "The micro-brief: frame it so reviewers stay on what helps", followUp: false,
      fields: [
        { key: "Problem", label: "The problem I'm solving", req: true, half: true, ph: "New hires wait 9 days for access" },
        { key: "Project", label: "The project and its goal", req: true, half: true, ph: "Onboarding checklist: access in 2 days" },
        { key: "Plan", label: "My original plan", half: true, ph: "One checklist run on day 1" },
        { key: "Progress", label: "Where I am, what's done", req: true, half: true, ph: "Checklist drafted, piloted with 2 hires" },
        { key: "WorkLink", label: "Link to the work", ph: "docs.google.com/document/d/…" },
      ],
      groups: [
        { title: "Stage", hint: "Momentum review points", chips: [{ label: "15%", sub: "Plan approved" }, { label: "30%", sub: "Checkpoint 1" }, { label: "50%", sub: "Checkpoint 2" }, { label: "70%", sub: "Checkpoint 3" }], on: ["50%"], max: 1, stage: true },
        {
          title: "What feedback you need", hint: "The FEEDBACK lens: pick one or two", max: 2, on: ["Enhancement", "Assumptions"],
          chips: [{ lt: "F", label: "Feasible" }, { lt: "E", label: "Execution" }, { lt: "E", label: "Enhancement" }, { lt: "D", label: "Deliverables" }, { lt: "B", label: "Behaviors" }, { lt: "A", label: "Assumptions" }, { lt: "C", label: "Clarity" }, { lt: "K", label: "Key next step" }],
          fields: [{ key: "Reviewers", label: "Who should review it" }],
        },
      ],
    },
  };
  const AREAS = ["App", "Website", "Process", "Other"];
  const STAGE_NOTES = {
    "15%": "Plan approved: is the plan feasible? What would you change before work starts?",
    "30%": "Checkpoint 1: direction. Is it heading the right way?",
    "50%": "Checkpoint 2: clarity and completeness. Is it understandable? What needs more depth?",
    "70%": "Checkpoint 3: polish and readiness. What would stop it shipping?",
  };

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const icon = (name, size = "") => `<svg class="ok-ico ${size}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const stageNote = (label) => `<b>At ${label}:</b> ${STAGE_NOTES[label]}`;

  function open(version) {
    const values = {};
    const box = document.createElement("dialog");
    box.className = "ok-popout framed fb-pop";
    box.setAttribute("aria-label", "Feedback");
    box.innerHTML =
      `<header><div><h2>Feedback</h2><p class="hint"></p></div><button type="button" class="iconbtn" data-close aria-label="Close">${icon("close", "s18")}</button></header>` +
      '<div class="body f7"></div><footer><p class="fb-note" role="status"></p><button type="button" class="ok-btn outlined fb-cancel" data-close>Cancel</button>' +
      `<button type="button" class="ok-btn outlined fb-send" data-send>${icon("send")}<span></span></button></footer>`;
    const body = box.querySelector(".body");
    const note = box.querySelector(".fb-note");
    const page = document.querySelector(".crumb-trail .crumb:not([hidden])").textContent;

    const field = (f) => {
      const attrs = `name="${f.key}" placeholder="${esc(f.ph)}"${f.req ? ` aria-required="true" data-label="${esc(f.label.replace(/\?$/, ""))}"` : ""}`;
      return (
        `<label class="field"><span class="lbl">${esc(f.label)}${f.req ? '<span class="req">*</span>' : '<span class="opt">Optional</span>'}</span>` +
        `${f.long ? `<textarea class="ok-textarea" ${attrs}>${esc(values[f.key])}</textarea>` : `<input class="ok-input" ${attrs} value="${esc(values[f.key])}">`}</label>`
      );
    };
    const fields = (list = []) => {
      const half = list.filter((f) => f.half);
      return (half.length ? `<div class="row2">${half.map(field).join("")}</div>` : "") + list.filter((f) => !f.half).map(field).join("");
    };
    const section = (title, hint, inner) => `<section class="sec"><header><b>${title}</b><span>${hint}</span></header><div class="b">${inner}</div></section>`;
    const chip = (g, c) => {
      const on = g.on.includes(c.label);
      return (
        `<button type="button" class="chip${on ? " on" : ""}" aria-pressed="${on}" data-chip="${c.label}">` +
        `${c.lt ? `<span class="lt">${c.lt}</span>` : ""}${c.sub ? `<b>${c.label}</b><small>${c.sub}</small>` : c.label}</button>`
      );
    };
    const group = (g) =>
      section(g.title, g.hint, `<div class="chips" data-max="${g.max}">${g.chips.map((c) => chip(g, c)).join("")}</div>${g.stage ? `<div class="note" data-stage>${stageNote(g.on[0])}</div>` : ""}${fields(g.fields)}`);

    const tiles = () =>
      `<div class="tiles">${Object.entries(KINDS)
        .map(([id, k]) => `<button type="button" class="tile tone-${k.tone}" data-kind="${id}"><span class="ic">${icon(k.icon, "s20")}</span><b>${k.tile}</b><span>${k.tileHint}</span></button>`)
        .join("")}</div>`;

    const form = (kind) => {
      const d = KINDS[kind];
      const tabs = Object.entries(KINDS)
        .map(([id, k]) => `<button type="button" class="ty tone-${k.tone}${id === kind ? " on" : ""}" aria-pressed="${id === kind}" data-kind="${id}">${icon(k.icon, "s18")}${k.tab}</button>`)
        .join("");
      const where =
        `<div class="auto"><i><em>App</em> OrkaChat ${esc(version)}</i><i><em>Page</em> ${esc(page)}</i>` +
        `<label class="fb-area"><span class="lbl">Area</span><select class="ok-select">${AREAS.map((a) => `<option>${a}</option>`).join("")}</select></label></div>`;
      return (
        `<button type="button" class="back" data-kind="">${icon("left")} All kinds of feedback</button><div class="types">${tabs}</div><div class="tone-${d.tone}">` +
        (kind === "ask" ? "" : section("Where", "Filled in for you", where)) +
        section(d.title, d.hint, fields(d.fields)) +
        d.groups.map(group).join("") +
        "</div>" +
        (d.followUp
          ? '<div class="rv-swrow"><span><b>Follow up with me</b><small>The team can reply to you about this</small></span><button type="button" class="ok-switch" role="switch" aria-checked="true" aria-label="Follow up with me"></button></div>'
          : "")
      );
    };

    function draw(kind) {
      const d = KINDS[kind];
      if (d) box.dataset.tone = d.tone;
      else delete box.dataset.tone;
      box.querySelector(".hint").textContent = d ? "Goes to the OrkaChat admins." : "What kind of feedback? It goes to the OrkaChat admins.";
      const send = box.querySelector("[data-send]");
      send.hidden = !d;
      send.querySelector("span").textContent = d?.send ?? "";
      note.textContent = "";
      body.innerHTML = d ? form(kind) : tiles();
      body.scrollTop = 0;
      body.querySelector(d ? ".ty.on" : ".tile").focus();
    }

    function pick(button) {
      const row = button.parentElement;
      const max = Number(row.dataset.max);
      const on = [...row.querySelectorAll(".on")];
      const set = (b, state) => {
        b.classList.toggle("on", state);
        b.setAttribute("aria-pressed", String(state));
      };
      if (max === 1) {
        on.forEach((b) => set(b, false));
        set(button, true);
        const stage = row.parentElement.querySelector("[data-stage]");
        if (stage) stage.innerHTML = stageNote(button.dataset.chip);
      } else if (on.includes(button)) set(button, false);
      else if (on.length < max) set(button, true);
    }

    function send() {
      const missing = [...body.querySelectorAll("[aria-required]")].filter((el) => !el.value.trim());
      for (const el of missing) el.closest(".field").classList.add("bad");
      missing[0]?.focus();
      note.textContent =
        missing.length > 1
          ? "A little more, please: fill in the boxes marked with a star."
          : missing.length
            ? `A little more, please: fill in "${missing[0].dataset.label}".`
            : "Sending feedback is coming soon. Nothing was sent.";
    }

    box.addEventListener("input", (e) => {
      if (!e.target.name) return;
      values[e.target.name] = e.target.value;
      e.target.closest(".field").classList.remove("bad");
    });
    box.addEventListener("click", (e) => {
      const t = e.target.closest("button");
      if (!t) return;
      if ("close" in t.dataset) box.close();
      else if ("kind" in t.dataset) draw(t.dataset.kind);
      else if ("chip" in t.dataset) pick(t);
      else if ("send" in t.dataset) send();
      else if (t.matches('[role="switch"]')) t.setAttribute("aria-checked", String(t.getAttribute("aria-checked") !== "true"));
    });
    box.addEventListener("close", () => box.remove());
    document.body.append(box);
    box.showModal();
    draw("");
  }

  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-feedback]");
    if (t) open(t.dataset.feedback);
  });
})();
