import type { Config } from "./auth/config";
import { sweepTrash } from "./chat/chat-removal";
import { sweepFiles } from "./chat/files";
import { checkAccess } from "./chat/sharing";
import type { Env } from "./env";
import { type CssEnv, globalCss } from "./global-css";
import { syncPeople } from "./people";
import { depsOf, failure, route } from "./route";
import { secured } from "./security";
import { widgetHost } from "./widget";

export { ConversationObject } from "./chat/conversation-object";
export { InboxObject } from "./chat/inbox-object";
export { PinObject } from "./chat/pin-object";

const NIGHTLY = "7 2 * * *";

function openerPolicy(pathname: string, cfg: Config | null): string {
  if (!cfg?.linked.length) return "same-origin";
  if (pathname === "/link") return "unsafe-none";
  return pathname === "/" ? "same-origin-allow-popups" : "same-origin";
}

export default {
  async fetch(req, env): Promise<Response> {
    const css = await globalCss(req, env);
    if (css) return css;
    const url = new URL(req.url);
    let cfg: Config | null = null;
    let res: Response;
    try {
      const deps = depsOf(env, url.host);
      cfg = deps.cfg;
      res = await route(req, deps);
    } catch (err) {
      res = failure(req, err);
    }
    return secured(res, url.protocol === "https:", cfg?.portalUrl, cfg ? widgetHost(url, cfg) : "", ["/", "/faq", "/docs"].includes(url.pathname) ? cfg?.ariaUrl : "", openerPolicy(url.pathname, cfg));
  },
  async scheduled(event, env): Promise<void> {
    const deps = depsOf(env);
    if (event.cron === NIGHTLY) return checkAccess(deps, true);
    const turn = (new Date(event.scheduledTime).getUTCMinutes() / 5) % 3;
    if (turn === 0) await syncPeople(deps);
    else if (turn === 1) await checkAccess(deps, false);
    else {
      await sweepFiles(deps.db, deps.cfg);
      await sweepTrash(deps.db, deps.cfg);
    }
  },
} satisfies ExportedHandler<Env & CssEnv>;
