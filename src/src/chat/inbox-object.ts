import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env";
import { type LiveEvent, tell } from "./objects";
import { announceOnline } from "./status";

const SOCKET_OPEN = 1;
const CHECK_EVERY_MS = 5 * 60 * 1000;
const SILENT_AFTER_MS = 100 * 1000;
const RECONNECT_WITHIN_MS = 10 * 1000;
const SOCKET_MAX_AGE_MS = 5 * 60 * 1000;
const SEND_BURST = 10;
const SENDS_PER_SECOND = 1;

export class InboxObject extends DurableObject<Env> {
  private sends = { left: SEND_BURST, at: Date.now() };
  private tail: Promise<void> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  override async fetch(req: Request): Promise<Response> {
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get("user") ?? "";
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [searchParams.get("session") ?? ""]);
    server.serializeAttachment(Date.now());
    this.ctx.waitUntil(this.inOrder(() => this.arrive(userId)).catch((err: unknown) => console.error("could not announce a person as online:", err)));
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    ws.close();
    await this.checkSoon();
  }

  override async webSocketError(): Promise<void> {
    await this.checkSoon();
  }

  override async alarm(): Promise<void> {
    await this.inOrder(async () => {
      if (this.isConnected()) return this.ctx.storage.setAlarm(Date.now() + CHECK_EVERY_MS);
      const userId = await this.ctx.storage.get<string>("user");
      if (userId) await announceOnline(this.env.DB, this.env, userId, false);
    });
  }

  async isOnline(): Promise<boolean> {
    return (await this.ctx.storage.getAlarm()) !== null;
  }

  private async arrive(userId: string): Promise<void> {
    const wasOnline = await this.isOnline();
    if (!wasOnline) await this.ctx.storage.put("user", userId);
    await this.ctx.storage.setAlarm(Date.now() + CHECK_EVERY_MS);
    if (!wasOnline) await announceOnline(this.env.DB, this.env, userId, true);
  }

  private async checkSoon(): Promise<void> {
    if (await this.isOnline()) await this.ctx.storage.setAlarm(Date.now() + RECONNECT_WITHIN_MS);
  }

  private isConnected(): boolean {
    let connected = false;
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== SOCKET_OPEN) continue;
      const heard = Math.max(this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0, ws.deserializeAttachment() as number);
      if (Date.now() - heard > SILENT_AFTER_MS) ws.close(4002, "no reply");
      else connected = true;
    }
    return connected;
  }

  private inOrder(work: () => Promise<void>): Promise<void> {
    const result = this.tail.then(work);
    this.tail = result.catch(() => undefined);
    return result;
  }

  async disconnect(sessionIds?: string[]): Promise<void> {
    const sockets = sessionIds ? sessionIds.flatMap((id) => this.ctx.getWebSockets(id)) : this.ctx.getWebSockets();
    for (const ws of sockets) ws.close(4003, "access changed");
    await this.checkSoon();
  }

  async takeSend(): Promise<boolean> {
    const now = Date.now();
    const left = Math.min(SEND_BURST, this.sends.left + ((now - this.sends.at) / 1000) * SENDS_PER_SECOND);
    this.sends = { left: left < 1 ? left : left - 1, at: now };
    return left >= 1;
  }

  async relay(userIds: string[], event: LiveEvent): Promise<void> {
    await tell(this.env, userIds, event);
  }

  async deliver(event: LiveEvent): Promise<void> {
    const text = JSON.stringify(event);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        if (Date.now() - (ws.deserializeAttachment() as number) > SOCKET_MAX_AGE_MS) ws.close(4001, "sign-in check due");
        else ws.send(text);
      } catch (err) {
        console.error("live delivery failed:", err);
      }
    }
  }
}
