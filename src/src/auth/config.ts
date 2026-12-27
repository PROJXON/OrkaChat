import { createRemoteJWKSet, type JWTVerifyGetKey } from "jose";
import { type DriveSettings, driveSettings } from "../chat/drive";
import type { ChatObjects } from "../chat/objects";

export interface AuthEnv {
  ORKAAUTH_ISSUER: string;
  ORKAAUTH_PORTAL_URL: string;
  ORKAAUTH_PEOPLE_KEY: string;
  ORKAAUTH_WEBHOOK_SECRET?: string;
  APP_CLIENT_ID: string;
  APP_URLS: string;
  WIDGET_ORIGINS?: string;
  ARIA_URL?: string;
  DRIVE_ID?: string;
  DRIVE_KEY?: string;
}

export interface Config extends DriveSettings {
  issuer: string;
  portalUrl: string;
  adminApi: string;
  externalApi: string;
  peopleKey: string;
  webhookSecret: string;
  clientId: string;
  appUrl: string;
  linked: string[];
  secure: boolean;
  widgetOrigins: string[];
  ariaUrl: string;
}

export interface Deps {
  cfg: Config;
  jwks: JWTVerifyGetKey;
  fetch: typeof fetch;
  db: D1Database;
  objects: ChatObjects;
}

export const SLUG = "orkachat";

function required(env: AuthEnv, name: keyof AuthEnv): string {
  const value = env[name];
  if (typeof value !== "string" || !value.trim()) throw new Error(`${name} is not set`);
  return value.trim();
}

function appUrls(raw: string): [string, ...string[]] {
  const urls = raw.split(/[\s,]+/).filter(Boolean);
  for (const url of urls) {
    if (!/^https?:\/\/[a-z0-9.-]+(:\d+)?\/$/.test(url)) throw new Error(`APP_URLS has an address that isn't valid: ${url}`);
  }
  return urls as [string, ...string[]];
}

function originOf(name: "WIDGET_ORIGINS" | "ARIA_URL", raw: string): string {
  let url: URL | null = null;
  try {
    url = new URL(raw);
  } catch {
    url = null;
  }
  if (!url || !/^https?:$/.test(url.protocol)) throw new Error(`${name} has an address that isn't valid: ${raw}`);
  return url.origin;
}

export function loadConfig(env: AuthEnv, host = ""): Config {
  const issuer = required(env, "ORKAAUTH_ISSUER").replace(/\/$/, "");
  if (!/\/auth\/v1$/.test(issuer)) throw new Error("ORKAAUTH_ISSUER must end in /auth/v1");
  const functions = issuer.replace(/\/auth\/v1$/, "/functions/v1");
  const urls = appUrls(required(env, "APP_URLS"));
  const appUrl = urls.find((url) => new URL(url).host === host) ?? urls[0];
  if (urls.some((url) => url.startsWith("https://"))) {
    const others = [issuer, env.ORKAAUTH_PORTAL_URL, env.ARIA_URL, env.WIDGET_ORIGINS].join(" ");
    if ([...urls, others].some((text) => /\bhttp:\/\//i.test(text))) throw new Error("APP_URLS uses https, so every other address must too");
  }
  return {
    issuer,
    portalUrl: required(env, "ORKAAUTH_PORTAL_URL").replace(/\/$/, ""),
    adminApi: `${functions}/admin`,
    externalApi: `${functions}/external/v1`,
    peopleKey: required(env, "ORKAAUTH_PEOPLE_KEY"),
    webhookSecret: env.ORKAAUTH_WEBHOOK_SECRET?.trim() ?? "",
    clientId: required(env, "APP_CLIENT_ID"),
    appUrl,
    linked: urls.filter((url) => url !== appUrl).map((url) => new URL(url).origin),
    secure: appUrl.startsWith("https://"),
    widgetOrigins: (env.WIDGET_ORIGINS ?? "").split(/[\s,]+/).filter(Boolean).map((raw) => originOf("WIDGET_ORIGINS", raw)),
    ariaUrl: env.ARIA_URL?.trim() ? originOf("ARIA_URL", env.ARIA_URL.trim()) : "",
    ...driveSettings(env),
  };
}

const jwksCache = new Map<string, JWTVerifyGetKey>();

export function remoteJwks(issuer: string): JWTVerifyGetKey {
  let set = jwksCache.get(issuer);
  if (!set) {
    set = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
    jwksCache.set(issuer, set);
  }
  return set;
}
