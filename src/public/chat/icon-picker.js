import { ApiError, api, userHeader } from "../live.js";
import { el, errorLine, iconUrl, showError } from "./dom.js";

const SIDE = 128;
const MAX_ZOOM = 4;
const STEP = 4;
const MAX_BYTES = 10 * 1024 * 1024;
const UPLOAD_WITHIN = 60_000;
const ARROWS = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] };

export function iconPicker(channel) {
  let image = null;
  let removed = false;
  let scale = 1;
  let left = 0;
  let top = 0;
  let drag = null;

  const canvas = el("canvas", {
    class: "crop",
    width: SIDE,
    height: SIDE,
    tabindex: "0",
    role: "img",
    "aria-label": "Icon preview. Drag it, or use the arrow keys, to move the picture.",
    pointerdown: onDown,
    pointermove: onMove,
    pointerup: onUp,
    pointercancel: onUp,
    keydown: onKey,
  });
  const current = channel?.icon && el("img", { class: "crop", src: iconUrl(channel.id, channel.icon), alt: "Current icon" });
  const file = el("input", { type: "file", accept: "image/png,image/jpeg,image/webp", hidden: true, change: pick });
  const choose = el("button", { type: "button", class: "ok-btn sm tonal", click: () => file.click() });
  const remove = el("button", { type: "button", class: "ok-btn sm outlined", click: drop }, "Remove icon");
  const zoom = el("input", { type: "range", min: "1", max: String(MAX_ZOOM), step: "0.01", value: "1", input: onZoom });
  const zoomLabel = el("label", {}, "Zoom", zoom);
  const note = el("p", {}, "Drag the picture to choose what shows.");
  const problem = errorLine();
  const node = el("div", { class: "icon-picker" }, canvas, current, el("div", { class: "fields" }, el("div", { class: "row-actions" }, choose, remove), zoomLabel, note, problem), file);

  const fitted = () => SIDE / Math.min(image.width, image.height);

  function draw() {
    left = Math.min(0, Math.max(SIDE - image.width * scale, left));
    top = Math.min(0, Math.max(SIDE - image.height * scale, top));
    const context = canvas.getContext("2d");
    context.clearRect(0, 0, SIDE, SIDE);
    context.imageSmoothingQuality = "high";
    context.drawImage(image, left, top, image.width * scale, image.height * scale);
  }

  function render() {
    const isKept = !!channel?.icon && !removed;
    canvas.hidden = !image;
    zoomLabel.hidden = !image;
    note.hidden = !image;
    if (current) current.hidden = !!image || removed;
    remove.hidden = !image && !isKept;
    choose.textContent = image || isKept ? "Change icon" : "Upload icon";
  }

  async function pick() {
    const [picked] = file.files;
    file.value = "";
    if (!picked) return;
    showError(problem, "");
    try {
      if (picked.size > MAX_BYTES) throw new Error("the picture is too large");
      const next = await createImageBitmap(picked);
      image?.close();
      image = next;
    } catch (err) {
      console.error("could not open the picture:", err);
      showError(problem, "This picture can't be used. Choose a PNG, JPG or WebP up to 10 MB.");
      return;
    }
    zoom.value = "1";
    scale = fitted();
    left = (SIDE - image.width * scale) / 2;
    top = (SIDE - image.height * scale) / 2;
    draw();
    render();
  }

  function drop() {
    image?.close();
    image = null;
    removed = true;
    render();
    choose.focus();
  }

  function onZoom() {
    const next = fitted() * Number(zoom.value);
    left = SIDE / 2 - ((SIDE / 2 - left) / scale) * next;
    top = SIDE / 2 - ((SIDE / 2 - top) / scale) * next;
    scale = next;
    draw();
  }

  function onDown(e) {
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }

  function onMove(e) {
    if (drag?.id !== e.pointerId) return;
    left += e.clientX - drag.x;
    top += e.clientY - drag.y;
    Object.assign(drag, { x: e.clientX, y: e.clientY });
    draw();
  }

  function onUp(e) {
    if (drag?.id === e.pointerId) drag = null;
  }

  function onKey(e) {
    const move = ARROWS[e.key];
    if (!move) return;
    e.preventDefault();
    left += move[0];
    top += move[1];
    draw();
  }

  async function upload(id) {
    const body = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    const res = await fetch(`/api/channels/${id}/icon`, { method: "PUT", headers: { ...userHeader(), "content-type": "image/png" }, body, signal: AbortSignal.timeout(UPLOAD_WITHIN) });
    if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => null))?.error ?? "unavailable");
  }

  render();
  return {
    node,
    async save(id) {
      if (image) await upload(id);
      else if (removed && channel?.icon) await api(`/channels/${id}/icon`, { method: "DELETE" });
    },
  };
}
