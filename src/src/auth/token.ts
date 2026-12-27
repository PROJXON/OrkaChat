import { errors, type JWTPayload, type JWTVerifyGetKey, jwtVerify } from "jose";
import { type Config, SLUG } from "./config";

export interface Claims {
  sub: string;
  groups: string[];
  codeAt?: number;
}

export class TokenError extends Error {}

const KEYS_UNAVAILABLE = new Set(["ERR_JOSE_GENERIC", "ERR_JWKS_TIMEOUT", "ERR_JWKS_INVALID"]);

const isGroups =(v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every((g) => typeof g === "string");

async function verify(token: string, jwks: JWTVerifyGetKey, issuer: string, audience: string): Promise<JWTPayload> {
  try {
    const { payload } = await jwtVerify(token, jwks, { algorithms: ["ES256"], issuer, audience, requiredClaims: ["sub", "iat", "exp"] });
    if (payload.aud !== audience) throw new TokenError("aud must be a single string");
    return payload;
  } catch (err) {
    throw err instanceof errors.JOSEError && !KEYS_UNAVAILABLE.has(err.code) ? new TokenError(`token rejected: ${err.message}`) : err;
  }
}

function lastCodeAt(amr: unknown): number {
  const entries = (Array.isArray(amr) ? amr : []) as ({ method?: unknown; timestamp?: unknown } | null)[];
  return Math.max(0, ...entries.map((e) => (e?.method === "totp" && typeof e.timestamp === "number" ? e.timestamp * 1000 : 0)));
}

export async function verifyAccessToken(token: string, cfg: Config, jwks: JWTVerifyGetKey): Promise<Claims> {
  const p = await verify(token, jwks, cfg.issuer, SLUG);
  if (p.client_id !== cfg.clientId) throw new TokenError("client_id mismatch");
  if (p.aal !== "aal2") throw new TokenError("aal2 required");
  if (!isGroups(p.groups)) throw new TokenError("groups missing");
  return { sub: p.sub as string, groups: p.groups, codeAt: lastCodeAt(p.amr) };
}

export async function verifyIdToken(token: string, cfg: Config, jwks: JWTVerifyGetKey, expected: { nonce: string; sub: string }): Promise<void> {
  const p = await verify(token, jwks, cfg.issuer, cfg.clientId);
  if (p.nonce !== expected.nonce) throw new TokenError("nonce mismatch");
  if (p.sub !== expected.sub) throw new TokenError("sub mismatch");
}
