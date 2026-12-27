import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Deps } from "./auth/config";
import { depsOf, route } from "./route";
import { secured } from "./security";
import { homePage } from "./shell";
import { openTestDb } from "./test-db";

let deps: Deps;
let close: () => Promise<void>;

beforeAll(async () => {
  const test = await openTestDb();
  deps = depsOf({
    DB: test.db,
    CONVERSATIONS: {} as Deps["objects"]["CONVERSATIONS"],
    INBOXES: {} as Deps["objects"]["INBOXES"],
    PINS: {} as Deps["objects"]["PINS"],
    ORKAAUTH_ISSUER: "https://auth.test/auth/v1",
    ORKAAUTH_PORTAL_URL: "https://portal.test",
    ORKAAUTH_PEOPLE_KEY: "key",
    APP_CLIENT_ID: "client",
    APP_URLS: "http://localhost/",
  });
  close = test.close;
});

afterAll(() => close());

const get = (path: string, on = deps) => route(new Request(`http://localhost${path}`), on);

describe("route", () => {
  it("reports healthy once the migrations are applied", async () => {
    const res = await get("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("reports unhealthy when the database fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = {
      prepare() {
        throw new Error("down");
      },
    } as unknown as D1Database;
    const res = await get("/health", { ...deps, db: broken });
    log.mockRestore();
    expect(res.status).toBe(503);
  });

  it("sends other addresses to the first one", async () => {
    const res = await route(new Request("http://other.test/"), deps);
    expect(res.headers.get("location")).toBe("http://localhost/");
  });

  it("offers every theme", () => {
    const person = { id: "a", orkahr_id: null, email: "a@x.test", name: "Ann", photo_url: null, active: 1 };
    const body = homePage({ person, role: "member", docs: false, portal: "https://portal.test" });
    for (const theme of ["light", "hybrid", "dark"]) expect(body).toContain(`data-theme-set="${theme}"`);
  });

  it("answers 404 for anything else", async () => {
    expect((await get("/nope")).status).toBe(404);
    expect((await route(new Request("http://localhost/", { method: "POST" }), deps)).status).toBe(404);
  });
});

describe("secured", () => {
  it("blocks framing and inline scripts", () => {
    const { headers } = secured(new Response("x"), false);
    expect(headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(headers.get("content-security-policy")).toContain("script-src 'self' 'wasm-unsafe-eval';");
    expect(headers.has("strict-transport-security")).toBe(false);
  });

  it("asks for HTTPS only when served over it", () => {
    expect(secured(new Response("x"), true).headers.has("strict-transport-security")).toBe(true);
  });
});
