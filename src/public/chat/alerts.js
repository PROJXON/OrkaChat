import { done } from "../crypto/vault.js";
import { summaryOf } from "./entries.js";
import { memberName } from "./groups.js";
import { nameOf } from "./list.js";

const SETTLE_MS = 800;
const AUDIO_WAIT_MS = 300;
const MAX_TEXT = 200;
const NOTES = [
  [660, 0],
  [880, 0.12],
];
const NOTE_S = 0.25;
const VOLUME = 0.12;
const SOUND = "orkachat-sound";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const hasSound = () => localStorage.getItem(SOUND) !== "off";
export const setSound = (on) => localStorage.setItem(SOUND, on ? "on" : "off");
export const permission = () => (typeof Notification === "undefined" ? "unsupported" : Notification.permission);

let audio = null;

async function canPlay() {
  try {
    audio ??= new AudioContext();
    if (audio.state !== "running") await Promise.race([audio.resume(), wait(AUDIO_WAIT_MS)]);
    return audio.state === "running";
  } catch (err) {
    console.error("could not get ready to play a sound:", err);
    return false;
  }
}

function chime() {
  for (const [pitch, after] of NOTES) {
    const at = audio.currentTime + after;
    const tone = audio.createOscillator();
    const level = audio.createGain();
    tone.frequency.value = pitch;
    level.gain.setValueAtTime(VOLUME, at);
    level.gain.exponentialRampToValueAtTime(0.001, at + NOTE_S);
    tone.connect(level).connect(audio.destination);
    tone.start(at);
    tone.stop(at + NOTE_S);
  }
}

export function openAlerts({ chats, userId, isQuiet, onOpen }) {
  const shown = new Map();
  let opening = null;

  const database = () =>
    (opening ??= (async () => {
      const request = indexedDB.open(`orkachat-alerts-${userId}`, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("alerted");
      return done(request);
    })().catch((err) => {
      opening = null;
      throw err;
    }));

  async function claim(id, seq) {
    try {
      const alerted = (await database()).transaction("alerted", "readwrite").objectStore("alerted");
      if ((await done(alerted.get(id))) >= seq) return false;
      await done(alerted.put(seq, id));
    } catch (err) {
      console.error("could not check for a repeated alert:", err);
    }
    return true;
  }

  const namesMe = ({ content }) => !!content?.mentions.some((m) => m.id === userId);

  function isWanted(chat, { id, seq }) {
    const entry = chat.entries.get(id);
    if (!entry || entry.message.deleted || seq <= chat.read_seq || isQuiet() || chat.alerts === "none") return false;
    return chat.alerts === "all" || namesMe(entry);
  }

  function textOf(chat, entry) {
    const sender = chat.group || chat.channel ? memberName(chat, entry.message.sender_id) : nameOf(chat);
    if (!entry.message.encrypted && entry.content) return `${chat.other ? "" : `${sender}: `}${summaryOf(entry.content).slice(0, MAX_TEXT)}`;
    if (namesMe(entry)) return `${sender} mentioned you`;
    return chat.other ? "New message" : `New message from ${sender}`;
  }

  function show(chat, { id, seq }, silent) {
    try {
      const note = new Notification(nameOf(chat), { body: textOf(chat, chat.entries.get(id)), tag: chat.id, renotify: true, silent });
      note.onclick = () => {
        note.close();
        window.focus();
        onOpen(chat.id);
      };
      shown.set(chat.id, { note, seq });
    } catch (err) {
      console.error("could not show an alert:", err);
    }
  }

  return {
    async consider(chat, messages) {
      await wait(SETTLE_MS);
      const message = messages.findLast((m) => isWanted(chat, m));
      if (!message || !chats.has(chat.id)) return;
      const sound = hasSound();
      const plays = sound && (await canPlay());
      const shows = permission() === "granted";
      if ((!plays && !shows) || !(await claim(chat.id, message.seq))) return;
      if (shows) show(chat, message, plays || !sound);
      if (plays) chime();
    },

    onRead(id, seq) {
      const alert = shown.get(id);
      if (!alert || alert.seq > seq) return;
      alert.note.close();
      shown.delete(id);
    },
  };
}
