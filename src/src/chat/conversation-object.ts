import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env";
import { saveCommit } from "./commits";
import { logged } from "./channels";
import { eraseChat, sweepTrash } from "./chat-removal";
import { driveSettings } from "./drive";
import { attachFiles, chatFolder, readyFiles, releaseFiles, sweepFiles } from "./files";
import { changeGroup, membersOf } from "./groups";
import { canPostIn, type Chat, detailsOf, loadChat, loadState, type Recipient, refusal } from "./message-state";
import { type ChangeResult, type CommitDraft, type CommitResult, type Draft, type EraseError, forgetChats, type GroupChange, type GroupError, type LiveEvent, type SwitchError, type SwitchStep, tell } from "./objects";
import { checkFolder, shareChats, shareFolder, updateAccess } from "./sharing";
import { type Message, MESSAGE_COLUMNS, type MessageRow, type Reaction, toMessage } from "./store";
import { changeEncryption } from "./switches";

const CHAT_LASTS_MS = 60 * 1000;

export class ConversationObject extends DurableObject<Env> {
  private tail: Promise<unknown> = Promise.resolve();
  private sharing: Promise<void> = Promise.resolve();
  private making = new Map<boolean, Promise<string>>();

  private chat: { found: Promise<Chat | null>; until: number } | null = null;

  async forget(): Promise<void> {
    this.chat = null;
  }

  private known(conversationId: string): Promise<Chat | null> {
    if (this.chat && this.chat.until > Date.now()) return this.chat.found;
    const chat = { found: loadChat(this.env.DB, conversationId), until: Date.now() + CHAT_LASTS_MS };
    const drop = () => {
      if (this.chat === chat) this.chat = null;
    };
    this.chat = chat;
    chat.found.then((found) => found ?? drop(), drop);
    return chat.found;
  }

  private stateOf(conversationId: string, userId: string, messageId: string, deviceId: string | null = null) {
    return loadState(this.env.DB, this.known(conversationId), conversationId, userId, messageId, deviceId);
  }

  async folder(conversationId: string, encrypted: boolean): Promise<string> {
    const started = this.making.get(encrypted);
    if (started) return started;
    const making = chatFolder(this.env.DB, driveSettings(this.env), conversationId, encrypted);
    this.making.set(encrypted, making);
    try {
      const id = await making;
      if (!encrypted) this.ctx.waitUntil(updateAccess(this.env, conversationId));
      return id;
    } catch (err) {
      this.making.delete(encrypted);
      throw err;
    }
  }

  async share(conversationId: string, isFull = false): Promise<void> {
    this.sharing = this.sharing.then(async () => {
      try {
        if (isFull) {
          this.ctx.waitUntil(updateAccess(this.env, conversationId));
          return await checkFolder(this.env.DB, driveSettings(this.env), conversationId);
        }
        const { changed, hasMore } = await shareFolder(this.env.DB, driveSettings(this.env), conversationId);
        if (changed.length) this.announce(changed, { type: "group", conversation_id: conversationId });
        if (hasMore) this.ctx.waitUntil(updateAccess(this.env, conversationId));
      } catch (err) {
        console.error("could not share a chat's Drive folder:", err);
      }
    });
    return this.sharing;
  }

  async shareAll(ids: string[], isFull: boolean): Promise<void> {
    await shareChats(this.env, ids, isFull);
  }

  async forgetAll(ids: string[]): Promise<void> {
    await forgetChats(this.env, ids);
  }

  async shareSoon(conversationId: string, left: string[] = []): Promise<void> {
    this.chat = null;
    if (left.length) this.announce(left, { type: "group", conversation_id: conversationId });
    this.ctx.waitUntil(this.share(conversationId));
  }

  async send(conversationId: string, userId: string, isAdmin: boolean, draft: Draft): Promise<ChangeResult> {
    return this.inOrder(async () => {
      const state = await this.stateOf(conversationId, userId, draft.id, draft.device_id);
      if (!state) return { ok: false, error: "not_found" };
      const { existing } = state;
      if (existing) {
        if (existing.conversation_id !== conversationId || existing.sender_id !== userId) return { ok: false, error: "id_taken" };
        return this.publish(conversationId, state.recipients, existing);
      }
      const error = refusal(state, draft, canPostIn(state, isAdmin));
      if (error) return { ok: false, error };
      const stored = await readyFiles(this.env.DB, conversationId, userId, draft.files, draft.encrypted);
      if (!stored) return { ok: false, error: "files_missing" };
      const files = draft.details?.files?.map((f) => ({ ...f, drive_id: stored.get(f.id) }));
      const row = await this.change(
        conversationId,
        this.env.DB.prepare(
          `INSERT INTO messages (id, conversation_id, seq, change_seq, sender_id, sender_device_id, epoch, encrypted, body, details, sent_at)
           SELECT ?, id, last_seq, last_seq, ?, ?, ?, ?, ?, ?, ? FROM conversations WHERE id = ?
           RETURNING ${MESSAGE_COLUMNS}`,
        ).bind(draft.id, userId, draft.device_id, draft.epoch, draft.encrypted ? 1 : 0, draft.body, detailsOf(draft, state, files), Date.now(), conversationId),
        ...(draft.files.length ? [attachFiles(this.env.DB, draft.id, draft.files)] : []),
      );
      return this.publish(conversationId, state.recipients, row);
    });
  }

  async edit(conversationId: string, userId: string, isAdmin: boolean, draft: Draft): Promise<ChangeResult> {
    return this.inOrder(async () => {
      const state = await this.stateOf(conversationId, userId, draft.id, draft.device_id);
      if (!state?.existing) return { ok: false, error: "not_found" };
      const { existing } = state;
      if (existing.conversation_id !== conversationId || existing.deleted_at !== null) return { ok: false, error: "not_found" };
      if (existing.sender_id !== userId) return { ok: false, error: "not_yours" };
      if (!!existing.encrypted !== draft.encrypted) return { ok: false, error: "encryption_changed" };
      const error = refusal(state, draft, canPostIn(state, isAdmin));
      if (error) return { ok: false, error };
      const row = await this.change(
        conversationId,
        this.env.DB.prepare(
          `UPDATE messages SET body = ?, details = ?, sender_device_id = ?, epoch = ?, edited_at = ?, change_seq = (SELECT last_seq FROM conversations WHERE id = ?)
           WHERE id = ? RETURNING ${MESSAGE_COLUMNS}`,
        ).bind(draft.body, detailsOf(draft, state, toMessage(existing).details?.files), draft.device_id, draft.epoch, Date.now(), conversationId, draft.id),
      );
      return this.publish(conversationId, state.recipients, row);
    });
  }

  async react(conversationId: string, userId: string, draft: Draft): Promise<ChangeResult> {
    return this.inOrder(async () => {
      const state = await this.stateOf(conversationId, userId, draft.id, draft.device_id);
      if (!state?.existing) return { ok: false, error: "not_found" };
      const { existing } = state;
      if (existing.conversation_id !== conversationId || existing.deleted_at !== null) return { ok: false, error: "not_found" };
      if (!state.recipients.some((r) => r.user_id === userId && r.from_seq < existing.seq)) return { ok: false, error: "not_found" };
      const error = refusal(state, draft, true);
      if (error) return { ok: false, error };
      const { encrypted, body, device_id, epoch } = draft;
      const row = await this.change(
        conversationId,
        this.env.DB.prepare(
          `UPDATE messages SET change_seq = (SELECT last_seq FROM conversations WHERE id = ?)
           WHERE id = ? RETURNING ${MESSAGE_COLUMNS}`,
        ).bind(conversationId, draft.id),
        this.env.DB.prepare(
          `INSERT INTO reactions (message_id, user_id, device_id, epoch, encrypted, body, seq)
           SELECT ?, ?, ?, ?, ?, ?, last_seq FROM conversations WHERE id = ?
           ON CONFLICT (message_id, user_id) DO UPDATE SET
             device_id = excluded.device_id, epoch = excluded.epoch, encrypted = excluded.encrypted, body = excluded.body, seq = excluded.seq`,
        ).bind(draft.id, userId, device_id, epoch, encrypted ? 1 : 0, body, conversationId),
      );
      return this.publish(conversationId, state.recipients, row, [{ user_id: userId, device_id, epoch, encrypted, body, seq: row.change_seq }]);
    });
  }

  async commit(conversationId: string, userId: string, draft: CommitDraft): Promise<CommitResult> {
    return this.inOrder(async () => {
      const result = await saveCommit(this.env.DB, conversationId, userId, draft);
      this.chat = null;
      if (result.ok) this.announce(await membersOf(this.env.DB, conversationId), { type: "epoch", conversation_id: conversationId, epoch: result.epoch });
      return result;
    });
  }

  async changeGroup(conversationId: string, actorId: string | null, change: GroupChange): Promise<GroupError | null> {
    return this.inOrder(async () => {
      const before = await membersOf(this.env.DB, conversationId);
      const error = await changeGroup(this.env.DB, conversationId, actorId, change);
      this.chat = null;
      if (error) return error;
      const after = await membersOf(this.env.DB, conversationId);
      this.announce([...new Set([...before, ...after])], { type: "group", conversation_id: conversationId });
      this.ctx.waitUntil(updateAccess(this.env, conversationId));
      return null;
    });
  }

  async changeEncryption(conversationId: string, userId: string, isAdmin: boolean, step: SwitchStep): Promise<SwitchError | null> {
    return this.inOrder(async () => {
      const error = await changeEncryption(this.env.DB, conversationId, userId, isAdmin, step);
      if (error) return error;
      this.ctx.waitUntil(updateAccess(this.env, conversationId));
      await this.announceChange(conversationId);
      return null;
    });
  }

  async erase(conversationId: string, userId: string, isAdmin: boolean): Promise<EraseError | null> {
    return this.inOrder(async () => {
      const members = await membersOf(this.env.DB, conversationId);
      const error = await eraseChat(this.env.DB, conversationId, userId, isAdmin);
      this.chat = null;
      if (error) return error;
      this.announce(members, { type: "group", conversation_id: conversationId });
      this.ctx.waitUntil(sweepTrash(this.env.DB, driveSettings(this.env)));
      return null;
    });
  }

  async announceChange(conversationId: string): Promise<void> {
    this.chat = null;
    this.announce(await membersOf(this.env.DB, conversationId), { type: "group", conversation_id: conversationId });
  }

  async remove(conversationId: string, userId: string, isAdmin: boolean, messageId: string): Promise<ChangeResult> {
    return this.inOrder(async () => {
      const state = await this.stateOf(conversationId, userId, messageId);
      if (!state) return { ok: false, error: "not_found" };
      const { existing } = state;
      if (!existing ||existing.conversation_id !== conversationId) return { ok: false, error: "not_found" };
      const isOwn = existing.sender_id === userId;
      if (!isOwn && !(state.channel && (isAdmin || state.moderator))) return { ok: false, error: "not_yours" };
      if (existing.deleted_at !== null) return this.publish(conversationId, state.recipients, existing);
      const log = isOwn ? [] : [logged(this.env.DB, userId, "channel.message_deleted", conversationId, { message_id: messageId, sender_id: existing.sender_id })];
      return this.wipe(conversationId, state.recipients, messageId, ...log);
    });
  }

  async removeReported(conversationId: string, actorId: string, messageId: string, reportId: string): Promise<"not_found" | null> {
    return this.inOrder(async () => {
      const db = this.env.DB;
      const [existing, chat] = await Promise.all([
        db.prepare(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE id = ? AND conversation_id = ?`).bind(messageId, conversationId).first<MessageRow>(),
        this.known(conversationId),
      ]);
      if (!existing || !chat) return "not_found";
      if (existing.deleted_at !== null) return null;
      const details = { report_id: reportId, message_id: messageId, sender_id: existing.sender_id };
      await this.wipe(conversationId, chat.recipients, messageId, logged(db, actorId, "report.message_removed", conversationId, details));
      return null;
    });
  }

  private async wipe(conversationId: string, recipients: Recipient[], messageId: string, ...log: D1PreparedStatement[]): Promise<ChangeResult> {
    const db = this.env.DB;
    const row = await this.change(
      conversationId,
      db
        .prepare(
          `UPDATE messages SET body = NULL, details = NULL, deleted_at = ?, change_seq = (SELECT last_seq FROM conversations WHERE id = ?)
           WHERE id = ? RETURNING ${MESSAGE_COLUMNS}`,
        )
        .bind(Date.now(), conversationId, messageId),
      db.prepare("DELETE FROM reactions WHERE message_id = ?").bind(messageId),
      releaseFiles(db, messageId),
      ...log,
    );
    this.ctx.waitUntil(sweepFiles(db, driveSettings(this.env)));
    return this.publish(conversationId, recipients, row);
  }

  private inOrder<T>(work: () => Promise<T>): Promise<T> {
    const result = this.tail.then(work);
    this.tail = result.catch(() => undefined);
    return result;
  }

  private async change(conversationId: string, write: D1PreparedStatement, ...also: D1PreparedStatement[]): Promise<MessageRow> {
    const [, written] = await this.env.DB.batch<MessageRow>([
      this.env.DB.prepare("UPDATE conversations SET last_seq = last_seq + 1 WHERE id = ?").bind(conversationId),
      write,
      ...also,
    ]);
    const row = written?.results[0];
    if (!row) throw new Error("the message change was not saved");
    return row;
  }

  private announce(userIds: string[], event: LiveEvent): void {
    this.ctx.waitUntil(tell(this.env, userIds, event));
  }

  private publish(conversationId: string, recipients: Recipient[], row: MessageRow, reactions: Reaction[] = []): ChangeResult {
    const message: Message = toMessage(row, reactions);
    this.announce(
      recipients.filter((r) => r.from_seq < row.seq).map((r) => r.user_id),
      { type: "message", conversation_id: conversationId, message },
    );
    return { ok: true, message };
  }
}
