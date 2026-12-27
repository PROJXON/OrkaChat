import type { Config } from "./auth/config";
import { gatePage, html, widgetPage } from "./shell";

const THEMES = ["light", "hybrid", "dark"];

export function widgetHost(url: URL, cfg: Config): string {
  const origin = url.searchParams.get("origin") ?? "";
  return url.pathname === "/widget" && cfg.widgetOrigins.includes(origin) ? origin : "";
}

export function widget(req: Request, cfg: Config): Response {
  const url = new URL(req.url);
  const host = widgetHost(url, cfg);
  if (!host) return html(gatePage("This site can't show OrkaChat."), 403);
  const theme = url.searchParams.get("theme") ?? "";
  return html(widgetPage(host, THEMES.includes(theme) ? theme : "light", url.searchParams.get("mini") === "1"));
}
