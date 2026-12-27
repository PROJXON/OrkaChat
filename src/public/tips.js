(() => {
  const GAP = 8;
  const DELAY = 400;
  const INFO_DELAY = 90;
  let box = null;
  let owner = null;
  let timer = 0;

  const targetOf = (node) => node?.closest?.("[data-tip]") ?? null;
  const isInfo = (t) => t.matches(".tip");

  function hide() {
    clearTimeout(timer);
    box?.remove();
    box = null;
    owner = null;
  }

  function place(t) {
    const { left, right, top, bottom } = t.closest(".dock")?.getBoundingClientRect() ?? { left: 0, right: innerWidth, top: 0, bottom: innerHeight };
    const at = t.getBoundingClientRect();
    const x = Math.max(left + GAP, Math.min(at.left + at.width / 2 - box.offsetWidth / 2, right - box.offsetWidth - GAP));
    const below = at.bottom + GAP;
    const y = below + box.offsetHeight <= bottom - GAP ? below : Math.max(top + GAP, at.top - GAP - box.offsetHeight);
    box.style.left = `${Math.round(x)}px`;
    box.style.top = `${Math.round(y)}px`;
  }

  function open(t) {
    if (!t.isConnected) return hide();
    box = document.createElement("div");
    box.className = `ok-tip${isInfo(t) ? " info" : ""}`;
    box.setAttribute("popover", "manual");
    box.setAttribute("aria-hidden", "true");
    box.textContent = t.dataset.tip;
    document.body.append(box);
    box.showPopover();
    place(t);
  }

  function show(t, delay = isInfo(t) ? INFO_DELAY : DELAY) {
    if (t === owner && (box || delay)) return;
    hide();
    if (!t.dataset.tip) return;
    owner = t;
    if (delay) timer = setTimeout(open, delay, t);
    else open(t);
  }

  document.addEventListener("pointerover", (e) => {
    if (e.pointerType === "touch") return;
    const t = targetOf(e.target);
    if (t) show(t);
    else if (owner && !owner.matches(":focus-visible")) hide();
  });
  document.documentElement.addEventListener("pointerleave", hide);
  document.addEventListener("focusin", (e) => {
    const t = targetOf(e.target);
    if (t && e.target.matches(":focus-visible")) show(t);
  });
  document.addEventListener("focusout", hide);
  document.addEventListener("click", (e) => {
    const t = targetOf(e.target);
    if (t && isInfo(t)) show(t, 0);
    else hide();
  });
  document.addEventListener("scroll", hide, true);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hide();
  });
})();
