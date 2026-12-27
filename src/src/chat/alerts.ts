import type { Deps } from "../auth/config";
import { isTooFast, tell } from "./objects";
import { fail, readJson } from "./request";
import type { Conversation } from "./conversations";

const isLevel = (v: unknown): v is Conversation["alerts"] => v === "all" || v === "mentions" || v === "none";

export async function saveHidden(req: Request, { db, objects }: Deps, userId: string, conversationId: string): Promise<Response> {
  const input = await readJson(req);
  if (input instanceof Response) return input;
  const { hidden } = input;
  if (typeof hidden !== "boolean") return fail("invalid");
  if (await isTooFast(objects, userId)) return fail("too_fast");
  const { meta } = await db.prepare("UPDATE members SET hidden = ? WHERE conversation_id = ? AND user_id = ?").bind(hidden ? 1 : 0, conversationId, userId).run();
  if (!meta.changes) return fail("not_found");
  await tell(objects, [userId], { type: "alerts" });
  return Response.json({ hidden });
}

export async function saveLevel(req: Request, { db, objects }: Deps, userId: string, conversationId: string): Promise<Response> {
  const input = await readJson(req);
  if (input instanceof Response) return input;
  const { alerts } = input;
  if (!isLevel(alerts)) return fail("invalid");
  if (await isTooFast(objects, userId)) return fail("too_fast");
  const { meta } = await db.prepare("UPDATE members SET alerts = ? WHERE conversation_id = ? AND user_id = ?").bind(alerts, conversationId, userId).run();
  if (!meta.changes) return fail("not_found");
  await tell(objects, [userId], { type: "alerts" });
  return Response.json({ alerts });
}
