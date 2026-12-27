import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPerson, syncPeople } from "../people";
import { route } from "../route";
import { openTestDb } from "../test-db";
import { type Deps, loadConfig, SLUG } from "./config";

const ISSUER = "https://auth.test/auth/v1";
const APP = "https://chat.one.test";
const PASS = "p".repeat(43);
const SESSION = "11111111-1111-4111-8111-111111111111";
const ENV = {
  ORKAAUTH_ISSUER: ISSUER,
  ORKAAUTH_PORTAL_URL: "https://portal.test",
  ORKAAUTH_PEOPLE_KEY: "key",
  APP_CLIENT_ID: "client",
  APP_URLS: `${APP}/ https://chat.two.test/`,
};

const ann = { id: "ann", email: "ann@x.test", name: "Ann <b>", photoUrl: "https://img.test/a.png", orkahrId: "hr-1" };
const bob = { id: "bob", email: "bob@x.test", name: "Bob", photoUrl: "http://img.test/b.png", orkahrId: null };

let deps: Deps;
let close: () => Promise<void>;
let key: CryptoKey;
let people: unknown[] | null;
let sessionStatus: number;
let passUsed: boolean;
let handle: string;
let nonce: string;
let calls: string[];

const sign = (claims: Record<string, unknown>, audience: string): Promise<string> =>
  new SignJWT({ jti: crypto.randomUUID(), ...claims }).setProtectedHeader({ alg: "ES256", kid: "k" }).setIssuer(ISSUER).setAudience(audience).setIssuedAt().setExpirationTime("10m").sign(key);

const access = (sub: string, over: Record<string, unknown> = {}): Promise<string> =>
  sign({ sub, client_id: "client", aal: "aal2", groups: ["OrkaChat-User", "OrkaChat-Admin"], ...over }, SLUG);

const orkaAuth = (async (input: RequestInfo | URL) => {
  const path = String(input).replace("https://auth.test", "");
  calls.push(path);
  if (path === "/functions/v1/external/v1/people") return people ? Response.json({ items: people }) : new Response(null, { status: 500 });
  if (path === "/functions/v1/admin/session") return sessionStatus === 200 ? Response.json({ sub: "ann", session_id: SESSION, groups: ["OrkaChat-User", "OrkaChat-Admin"] }) : new Response(null, { status: sessionStatus });
  if (path === "/functions/v1/admin/session/end-current") return new Response(null, { status: 200 });
  if (path === "/functions/v1/external/v1/chat/redeem") {
    if (passUsed) return new Response(null, { status: 410 });
    passUsed = true;
    return Response.json({ handle });
  }
  if (path === "/functions/v1/admin/chat-session") return sessionStatus === 200 ? Response.json({ sub: "ann", session_id: SESSION, groups: ["OrkaChat-Owner"] }) : new Response(null, { status: 401 });
  if (path === "/auth/v1/oauth/token")
    return Response.json({ access_token: await access("ann"), refresh_token: "r", expires_in: 600, id_token: await sign({ sub: "ann", nonce }, "client") });
  throw new Error(`unexpected call: ${path}`);
}) as typeof fetch;

const get = (path: string, cookie = ""): Promise<Response> => route(new Request(APP + path, { headers: { cookie } }), deps);
const post = (path: string, { cookie = "", origin = APP, body }: { cookie?: string; origin?: string; body?: unknown } = {}): Promise<Response> =>
  route(new Request(APP + path, { method: "POST", headers: { cookie, origin }, body: JSON.stringify(body ?? {}) }), deps);
const cookiesOf = (res: Response): string =>
  (res.headers as unknown as { getSetCookie(): string[] })
    .getSetCookie()
    .filter((c) => !c.includes("Max-Age=0"))
    .map((c) => c.split(";")[0])
    .join("; ");

beforeAll(async () => {
  const pair = await generateKeyPair("ES256");
  key = pair.privateKey;
  const test = await openTestDb();
  close = test.close;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: "k", alg: "ES256" };
  deps = { cfg: loadConfig(ENV, "chat.one.test"), jwks: createLocalJWKSet({ keys: [jwk] }), fetch: orkaAuth, db: test.db, objects: {} as Deps["objects"] };
});

afterAll(() => close());

beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  people = [ann, bob];
  sessionStatus = 200;
  passUsed = false;
  handle = crypto.randomUUID().replaceAll("-", "").padEnd(43, "h");
  calls = [];
  await deps.db.prepare("DELETE FROM users").run();
});

describe("config", () => {
  it("picks the address the request came in on", () => {
    expect(loadConfig(ENV, "chat.two.test").appUrl).toBe("https://chat.two.test/");
    expect(loadConfig(ENV, "other.test").appUrl).toBe(`${APP}/`);
  });
});

describe("people sync", () => {
  it("stores people and keeps only https photos", async () => {
    expect(await syncPeople(deps)).toBe(true);
    expect(await getPerson(deps.db, "ann")).toEqual({ id: "ann", orkahr_id: "hr-1", email: "ann@x.test", name: "Ann <b>", photo_url: "https://img.test/a.png", active: 1, suspended_at: null });
    expect((await getPerson(deps.db, "bob"))?.photo_url).toBeNull();
  });

  it("marks missing people inactive, brings them back, and moves an OrkaHR ID", async () => {
    await syncPeople(deps);
    people = [{ ...bob, orkahrId: "hr-1" }];
    await syncPeople(deps);
    expect(await getPerson(deps.db, "ann")).toMatchObject({ active: 0, orkahr_id: null });
    expect(await getPerson(deps.db, "bob")).toMatchObject({ active: 1, orkahr_id: "hr-1" });
    people = [ann, bob];
    await syncPeople(deps);
    expect(await getPerson(deps.db, "ann")).toMatchObject({ active: 1, orkahr_id: "hr-1" });
  });

  it("changes nothing when OrkaAuth fails or sends an empty or broken list", async () => {
    await syncPeople(deps);
    for (const bad of [null, [], [ann, { id: 7 }]]) {
      people = bad;
      expect(await syncPeople(deps)).toBe(false);
    }
    expect((await getPerson(deps.db, "bob"))?.active).toBe(1);
  });
});

describe("sign-in", () => {
  it("signs in through OrkaAuth, shows the role, and signs out", async () => {
    const start = await get("/");
    const url = new URL(start.headers.get("location")!);
    expect(url.searchParams.get("redirect_uri")).toBe(`${APP}/auth/callback`);
    nonce = url.searchParams.get("nonce")!;

    const back = await get(`/auth/callback?code=c&state=${url.searchParams.get("state")}`, cookiesOf(start));
    expect(back.status).toBe(303);
    const cookie = cookiesOf(back);
    const page = await get("/", cookie);
    const body = await page.text();
    expect(page.status).toBe(200);
    expect(body).toContain("Ann &lt;b&gt;");
    expect(body).toContain("<span>Admin</span>");

    const out = await post("/auth/logout", { cookie });
    expect(out.headers.get("location")).toBe("https://portal.test/");
    expect(cookiesOf(out)).toBe("");
    expect(calls).toContain("/functions/v1/admin/session/end-current");
    expect((await get("/", cookie.split("; ")[0])).status).toBe(303);
  });

  it("refuses a wrong state and a sign-out from another site", async () => {
    const start = await get("/");
    expect((await get("/auth/callback?code=c&state=wrong", cookiesOf(start))).status).toBe(400);
    expect((await post("/auth/logout", { origin: "https://evil.test" })).status).toBe(403);
  });

  it("refuses tokens for another app, client or without MFA", async () => {
    await syncPeople(deps);
    const bad = [await sign({ sub: "ann", client_id: "client", aal: "aal2", groups: ["x"] }, "orkaaria"), await access("ann", { client_id: "other" }), await access("ann", { aal: "aal1" }), await access("ann", { groups: [] })];
    for (const token of bad) expect((await get("/", `__Host-oc_at=${token}`)).status).toBe(303);
  });

  it("refuses a deactivated person on the next request", async () => {
    await syncPeople(deps);
    sessionStatus = 401;
    expect((await get("/", `__Host-oc_at=${await access("ann")}`)).status).toBe(303);
    sessionStatus = 200;
    people = [bob];
    await syncPeople(deps);
    expect((await get("/", `__Host-oc_at=${await access("ann")}`)).status).toBe(403);
  });

  it("fails closed when OrkaAuth can't answer", async () => {
    await syncPeople(deps);
    sessionStatus = 500;
    expect((await get("/", `__Host-oc_at=${await access("ann")}`)).status).toBe(503);
  });
});

describe("one-time pass", () => {
  it("opens a session once and fails on reuse", async () => {
    const res = await post("/widget/pass", { body: { pass: PASS } });
    expect(res.status).toBe(200);
    const page = await get("/", cookiesOf(res));
    expect(await page.text()).toContain("<span>Owner</span>");
    expect((await post("/widget/pass", { body: { pass: PASS } })).status).toBe(410);
  });

  it("refuses another site, a malformed pass and an ended session", async () => {
    expect((await post("/widget/pass", { origin: "https://evil.test", body: { pass: PASS } })).status).toBe(403);
    expect((await post("/widget/pass", { body: { pass: "short" } })).status).toBe(400);
    sessionStatus = 401;
    expect((await get("/", `__Host-oc_pass=${handle}`)).status).toBe(303);
  });
});
