import type { Deps } from "../auth/config";
import { isTooFast } from "./objects";
import { fail, readJson } from "./request";
import { type Message, MESSAGE_COLUMNS, type MessageRow, toMessage } from "./store";

const MAX_TEXT_CHARS = 200;
const MAX_WORDS = 20;
const RESULTS = 50;

interface Found {
  messages: (Message & { conversation_id: string })[];
  more: boolean;
}

async function findMessages(db: D1Database, userId: string, words: string[]): Promise<Found> {
  const { results } = await db
    .prepare(
      `SELECT ${MESSAGE_COLUMNS} FROM messages
       WHERE rowid IN (SELECT rowid FROM message_words WHERE message_words MATCH ?1) AND encrypted = 0 AND deleted_at IS NULL
         AND seq > (SELECT m.from_seq FROM members m WHERE m.conversation_id = messages.conversation_id AND m.user_id = ?2)
       ORDER BY sent_at DESC LIMIT ?3`,
    )
    .bind(words.map((w) => `"${w}"*`).join(" "), userId, RESULTS + 1)
    .all<MessageRow>();
  return { messages: results.slice(0, RESULTS).map((r) => ({ ...toMessage(r), conversation_id: r.conversation_id })), more: results.length > RESULTS };
}

export async function searchApi(req: Request, deps: Deps, userId: string): Promise<Response> {
  const input = await readJson(req);
  if (input instanceof Response) return input;
  const { text } = input;
  if (typeof text !== "string" || text.length > MAX_TEXT_CHARS) return fail("invalid");
  const words = text.normalize("NFC").match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  if (!words.length || words.length > MAX_WORDS) return fail("invalid");
  if (await isTooFast(deps.objects, userId)) return fail("too_fast");
  return Response.json(await findMessages(deps.db, userId, words));
}
