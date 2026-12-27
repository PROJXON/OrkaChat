import { ACTIVE_MEMBERS, blockedIn } from "./access";
import { type GroupState, groupState } from "./keys";
import type { ChangeError, Draft } from "./objects";
import { type Details, MESSAGE_COLUMNS, type MessageRow } from "./store";

export interface Recipient {
  user_id: string;
  from_seq: number;
  moderator: number;
  muted_until: number | null;
}

interface State {
  encrypted: boolean;
  archived: boolean;
  channel: boolean;
  moderator: boolean;
  muted: boolean;
  read_only: boolean;
  blocked: boolean;
  recipients: Recipient[];
  existing: MessageRow | null;
  group: GroupState | null;
}

export interface Chat {
  kind: string;
  encrypted: number;
  archived_at: number | null;
  posting: string;
  blocked: number;
  recipients: Recipient[];
}

const isShared = ({ id, name }: Details["mentions"][number]): boolean => (id === "everyone" && name === "everyone") || id === `group:${name}`;

export const detailsOf = ({ details }: Draft, { recipients }: State, files: Details["files"]): string | null =>
  details && JSON.stringify({ ...details, mentions: details.mentions.filter((m) => isShared(m) || recipients.some((r) => r.user_id === m.id)), files });

export const canPostIn = (state: State, isAdmin: boolean): boolean => !state.read_only || isAdmin || state.moderator;

export async function loadChat(db: D1Database, conversationId: string): Promise<Chat | null> {
  const [conversation, members] = (await db.batch([
    db
      .prepare(`SELECT c.kind, c.encrypted, c.archived_at, c.posting, ${blockedIn("c", "(SELECT MIN(user_id) FROM members WHERE conversation_id = c.id)")} AS blocked FROM conversations c WHERE c.id = ?`)
      .bind(conversationId),
    db
      .prepare(
        `SELECT m.user_id, m.from_seq, m.moderator, l.muted_until FROM ${ACTIVE_MEMBERS}
         LEFT JOIN channel_limits l ON l.conversation_id = m.conversation_id AND l.user_id = m.user_id WHERE m.conversation_id = ?`,
      )
      .bind(conversationId),
  ])) as [D1Result<Omit<Chat, "recipients">>, D1Result<Recipient>];
  const found = conversation.results[0];
  return found ? { ...found, recipients: members.results } : null;
}

export async function loadState(db: D1Database, loading: Promise<Chat | null>, conversationId: string, userId: string, messageId: string, deviceId: string | null): Promise<State | null> {
  const [chat, [message, group]] = await Promise.all([
    loading,
    db.batch([db.prepare(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE id = ?`).bind(messageId), ...(deviceId === null ? [] : [groupState(db, conversationId, userId, deviceId)])]) as Promise<
      [D1Result<MessageRow>, D1Result<GroupState>?]
    >,
  ]);
  const member = chat?.recipients.find((r) => r.user_id === userId);
  if (!chat || !member) return null;
  return {
    encrypted: !!chat.encrypted,
    archived: chat.archived_at !== null,
    channel: chat.kind === "channel",
    moderator: !!member.moderator,
    muted: (member.muted_until ?? 0) > Date.now(),
    read_only: chat.posting === "moderators",
    blocked: !!chat.blocked,
    recipients: chat.recipients,
    existing: message.results[0] ?? null,
    group: group?.results[0] ?? null,
  };
}

export function refusal(state: State, draft: Draft, canPost: boolean): ChangeError | null {
  if (state.blocked) return "refused";
  if (state.archived) return "archived";
  if (state.muted) return "muted";
  if (!canPost) return "read_only";
  if (state.encrypted !== draft.encrypted) return "encryption_changed";
  if (draft.device_id === null) return null;
  const { group } = state;
  if (!group?.joined) return "not_in_group";
  if (group.epoch !== draft.epoch) return "stale_epoch";
  return group.outdated ? "devices_changed" : null;
}
