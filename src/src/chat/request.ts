const MAX_REQUEST_BYTES = 64 * 1024;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const MAX_ID_CHARS = 200;

const STATUS = {
  signed_out: 401,
  inactive: 403,
  suspended: 403,
  refused: 403,
  not_yours: 403,
  muted: 403,
  read_only: 403,
  mfa_required: 403,
  device_locked: 403,
  wrong_pin: 403,
  pin_locked: 403,
  not_found: 404,
  no_pin: 404,
  id_taken: 409,
  no_devices: 409,
  encryption_changed: 409,
  stale_epoch: 409,
  not_in_group: 409,
  devices_changed: 409,
  files_missing: 409,
  history_changed: 409,
  too_many: 409,
  archived: 409,
  too_large: 413,
  invalid: 422,
  upgrade_required: 426,
  too_fast: 429,
  limit_reached: 503,
  unavailable: 503,
} as const;

export const fail = (error: keyof typeof STATUS): Response =>
  Response.json({ error }, { status: STATUS[error], headers: error === "too_fast" ? { "retry-after": "1" } : {} });

export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
export const isBase64 = (v: unknown): v is string => typeof v === "string" && v.length % 4 === 0 && BASE64.test(v);
export const isCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
export const isId = (v: unknown): v is string => typeof v === "string" && !!v && v.length <= MAX_ID_CHARS;
export const isUuidList = (v: unknown, max: number): v is string[] => Array.isArray(v) && v.length <= max && v.every(isUuid) && new Set(v).size === v.length;

export function countOf(text: string | null, fallback: number | null = null): number | null {
  if (text === null) return fallback;
  return /^\d{1,16}$/.test(text) ? Number(text) : null;
}

export function parseObject(text: string): Record<string, unknown> | Response {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : fail("invalid");
  } catch {
    return fail("invalid");
  }
}

export async function readBytes(req: Request, limit: number): Promise<Blob | Response> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (req.body) {
    for await (const chunk of req.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength;
      if (size > limit) return fail("too_large");
      chunks.push(chunk);
    }
  }
  return new Blob(chunks);
}

export async function readJson(req: Request, limit = MAX_REQUEST_BYTES): Promise<Record<string, unknown> | Response> {
  const body = await readBytes(req, limit);
  return body instanceof Response ? body : parseObject(await body.text());
}
