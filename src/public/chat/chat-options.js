import { api } from "../live.js";

export function chatOptions({ chats, notify }) {
  const post = (id, path, body) => api(`/conversations/${id}/${path}`, { method: "POST", body });

  return {
    async setAlerts(id, level) {
      chats.get(id).alerts = (await post(id, "alerts", { alerts: level })).alerts;
      notify(id);
    },

    async setNickname(id, nickname) {
      chats.get(id).nickname = (await post(id, "nickname", { nickname })).nickname;
      notify();
    },

    async setBlocked(id, blocked) {
      chats.get(id).blocked = (await post(id, "block", { blocked })).blocked;
      notify();
    },

    async setHidden(id, hidden) {
      chats.get(id).hidden = (await post(id, "hide", { hidden })).hidden;
      notify();
    },

    report: (id, note, messages) => post(id, "report", { note, messages }),
  };
}
