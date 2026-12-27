export interface CssEnv {
  ASSETS: Fetcher;
  ORKA_CSS_URL?: string;
}

export async function globalCss(req: Request, env: CssEnv): Promise<Response | null> {
  const { pathname } = new URL(req.url);
  if (pathname !== "/global.css") return null;
  const source = (env.ORKA_CSS_URL ?? "").trim().replace(/\/+$/, "");
  if (source.startsWith("https://")) {
    try {
      const res = await fetch(`${source}/global.css`, { cf: { cacheEverything: true, cacheTtl: 300 }, signal: AbortSignal.timeout(3000) });
      if (res.ok && res.headers.get("content-type")?.startsWith("text/css")) {
        return new Response(res.body, { headers: { "content-type": "text/css; charset=utf-8", "cache-control": "public, max-age=300", "x-content-type-options": "nosniff" } });
      }
      console.error(`ORKA_CSS_URL answered ${res.status}; using the built-in copy`);
    } catch (err) {
      console.error("ORKA_CSS_URL could not be reached; using the built-in copy", err);
    }
  }
  return env.ASSETS.fetch(req);
}
