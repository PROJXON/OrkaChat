import type { ConversationObject } from "./conversation-object";
import type { InboxObject } from "./inbox-object";
import type { PinObject } from "./pin-object";
import type { Details, Message } from "./store";

export const CALLS_PER_RUN = 15;

export interface ChatObjects {
  PINS: DurableObjectNamespace<PinObject>;
  CONVERSATIONS: DurableObjectNamespace<ConversationObject>;
  INBOXES: DurableObjectNamespace<InboxObject>;
}

export type LiveEvent =
  | { type: "devices" }
  | { type: "keys" }
  | { type: "alerts" }
  | { type: "group"; conversation_id: string }
  | { type: "epoch"; conversation_id: string; epoch: number }
  | { type: "message"; conversation_id: string; message: Message }
  | { type: "read"; conversation_id: string; read_seq: number; unread: number }
  | { type: "seen"; conversation_id: string; user_id: string; read_seq: number; from_seq: number }
  | { type: "typing"; conversation_id: string; user_id: string }
  | { type: "presence"; user_id: string; status: Status | null };

export const STATUSES = ["available", "busy", "dnd", "away", "offline"] as const;
export type Status = (typeof STATUSES)[number];

export interface Draft {
  id: string;
  encrypted: boolean;
  body: string;
  details: Details | null;
  device_id: string | null;
  epoch: number | null;
  files: string[];
}

export interface CommitDraft {
  device_id: string;
  epoch: number;
  commit: string;
  welcome: string | null;
  group_info: string;
  added: string[];
  removed: string[];
}

export type ChangeError = "not_found" | "not_yours" | "id_taken" | "encryption_changed" | "stale_epoch" | "not_in_group" | "devices_changed" | "archived" | "files_missing" | "muted" | "read_only" | "refused";
export type ChangeResult = { ok: true; message: Message } | { ok: false; error: ChangeError };
export type CommitResult = { ok: true; epoch: number } | { ok: false; error: "not_found" | "stale_epoch" | "devices_changed" };

export type GroupChange =
  | { type: "add"; user_ids: string[] }
  | { type: "remove"; user_id: string }
  | { type: "hand_over"; user_id: string }
  | { type: "edit"; name: string; members_add: boolean };
export type GroupError = "not_found" | "not_yours" | "too_many";
export type EraseError = "not_found" | "not_yours";

export type SwitchStep = { type: "decline" } | { type: "ask" | "switch"; number: number; encrypted: boolean; device_id: string; payload: string; signature: string };
export type SwitchError = "not_found" | "no_devices" | "not_yours" | "encryption_changed" | "archived" | "refused";

export const inboxOf = (objects: ChatObjects, userId: string) => objects.INBOXES.get(objects.INBOXES.idFromName(userId));

export const isTooFast = async (objects: ChatObjects, userId: string): Promise<boolean> => !(await inboxOf(objects, userId).takeSend());

export const pinOf = (objects: ChatObjects, userId: string) => objects.PINS.get(objects.PINS.idFromName(userId));
export const conversationOf = (objects: ChatObjects, id: string) => objects.CONVERSATIONS.get(objects.CONVERSATIONS.idFromName(id));

export function groupsOf(ids: string[]): [first: string, ids: string[]][] {
  const size = Math.max(CALLS_PER_RUN, Math.ceil(ids.length / CALLS_PER_RUN));
  const groups: [string, string[]][] = [];
  for (let i = 0; i < ids.length; i += size) groups.push([ids[i] as string, ids.slice(i, i + size)]);
  return groups;
}

async function spread(ids: string[], one: (id: string) => Promise<void>, many: (first: string, ids: string[]) => Promise<void>, problem: string): Promise<void> {
  const calls = ids.length <= CALLS_PER_RUN ? ids.map(one) : groupsOf(ids).map(([first, group]) => many(first, group));
  for (const done of await Promise.allSettled(calls)) if (done.status === "rejected") console.error(problem, done.reason);
}

export const tell = (objects: ChatObjects, userIds: string[], event: LiveEvent): Promise<void> =>
  spread(
    userIds,
    (id) => inboxOf(objects, id).deliver(event),
    (first, group) => inboxOf(objects, first).relay(group, event),
    "live delivery failed:",
  );

export const forgetChats = (objects: ChatObjects, ids: string[]): Promise<void> =>
  spread(
    ids,
    (id) => conversationOf(objects, id).forget(),
    (first, group) => conversationOf(objects, first).forgetAll(group),
    "could not refresh a chat's members:",
  );
