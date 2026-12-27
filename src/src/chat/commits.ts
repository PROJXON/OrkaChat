import { isActiveMember } from "./access";
import { deviceEpoch } from "./keys";
import type { CommitDraft, CommitResult } from "./objects";
import { AWAITING_KEYS } from "./store";

export async function saveCommit(db: D1Database, conversationId: string, userId: string, draft: CommitDraft): Promise<CommitResult> {
  const added = JSON.stringify(draft.added);
  const [conversation, known] = (await db.batch([
    deviceEpoch(db, conversationId, userId, draft.device_id),
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM devices d JOIN members m ON m.user_id = d.user_id
         WHERE m.conversation_id = ? AND d.id IN (SELECT value FROM json_each(?))`,
      )
      .bind(conversationId, added),
  ])) as [D1Result<{ epoch: number }>, D1Result<{ n: number }>];
  const found = conversation.results[0];
  if (!found) return { ok: false, error: "not_found" };
  if (found.epoch !== draft.epoch) return { ok: false, error: "stale_epoch" };
  if (known.results[0]?.n !== draft.added.length) return { ok: false, error: "devices_changed" };
  const epoch = found.epoch + 1;
  await db.batch([
    db.prepare("UPDATE conversations SET epoch = ?, group_info = ? WHERE id = ?").bind(epoch, draft.group_info, conversationId),
    db
      .prepare("INSERT INTO commits (conversation_id, epoch, device_id, data, welcome, added) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(conversationId, epoch, draft.device_id, draft.commit, draft.welcome, added),
    db
      .prepare(
        `UPDATE conversation_devices SET removed = 1 WHERE conversation_id = ?1 AND device_id IN (SELECT value FROM json_each(?2))
           AND NOT EXISTS (SELECT 1 FROM devices d WHERE d.id = conversation_devices.device_id AND d.admitted_at IS NOT NULL AND ${isActiveMember("?1", "d.user_id")})`,
      )
      .bind(conversationId, JSON.stringify(draft.removed)),
    db
      .prepare("INSERT INTO conversation_devices (conversation_id, device_id) SELECT ?, value FROM json_each(?) WHERE true ON CONFLICT DO UPDATE SET removed = 0")
      .bind(conversationId, JSON.stringify([...draft.added, draft.device_id])),
    db
      .prepare(
        `UPDATE members SET read_seq = c.last_seq, from_seq = c.last_seq FROM conversations c
         WHERE c.id = members.conversation_id AND members.conversation_id = ? AND members.user_id = ? AND members.from_seq = ${AWAITING_KEYS}`,
      )
      .bind(conversationId, userId),
  ]);
  return { ok: true, epoch };
}
