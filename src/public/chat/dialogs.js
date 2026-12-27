import { el, errorLine, icon, showError } from "./dom.js";

function openDialog(parent, title, props, ...parts) {
  const dialog = el("dialog", { "aria-label": title, close: () => dialog.remove(), ...props }, ...parts);
  parent.append(dialog);
  dialog.showModal();
  return dialog;
}

const submitWith = ({ problem, submit, action, busy, onSubmit, close }) =>
  async function run(e) {
    e.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    submit.textContent = busy;
    showError(problem, "");
    const text = await onSubmit();
    if (!text) return close();
    showError(problem, text);
    submit.textContent = action;
    submit.disabled = false;
  };

export function framedDialog(parent, title, ...parts) {
  const header = el("header", {}, el("h2", {}, title), el("button", { type: "button", class: "iconbtn", "aria-label": "Close", click: () => dialog.close() }, icon("close")));
  const dialog = openDialog(parent, title, { class: "ok-popout framed" }, header, ...parts);
  return dialog;
}

export function framedForm({ parent = document.body, title, body, action, busy, wide = false, onSubmit }) {
  const problem = errorLine();
  const submit = el("button", { type: "submit", form: "framed-form", class: "ok-btn filled" }, action);
  const run = submitWith({ problem, submit, action, busy, onSubmit, close: () => dialog.close() });
  const dialog = framedDialog(parent, title, el("form", { class: "body", id: "framed-form", submit: run }, ...body), el("footer", {}, problem, submit));
  dialog.classList.toggle("wide", wide);
}

export function formDialog({ title, body, field = [], action, busy, kind = "filled", later = "Cancel", parent = document.body, onSubmit, onDone = () => {} }) {
  const problem = errorLine();
  const submit = el("button", { type: "submit", class: `ok-btn ${kind}` }, action);
  const close = () => {
    dialog.close();
    onDone();
  };
  const run = submitWith({ problem, submit, action, busy, onSubmit, close });
  const footer = el("footer", {}, el("button", { type: "button", class: `ok-btn ${kind === "danger" ? "outlined" : "text"}`, click: () => dialog.close() }, later), submit);
  const dialog = openDialog(parent, title, { class: "ok-popout" }, el("h2", {}, title), el("form", { class: "fields", submit: run }, ...body, ...field, problem, footer));
}
