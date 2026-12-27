import { isFileName } from "./files";
import type { Draft } from "./objects";
import { fail, isBase64, isCount, isUuid, isUuidList, parseObject } from "./request";
import type { Details } from "./store";

const MAX_BODY_BYTES = 32 * 1024;
const MAX_REACTION_CHARS = 2048;
const MAX_MENTIONS = 50;
const MAX_FILES = 10;
const MAX_FORMAT = 200;
const FORMATS = ["bold", "italic", "strike", "code", "bullet", "number", "markdown"];
const MAX_NAME_CHARS = 200;

const isMention = (v: unknown): v is Details["mentions"][number] => {
  const { id, name } = (v ?? {}) as Record<string, unknown>;
  return typeof id === "string" && typeof name === "string" && !!name && Math.max(id.length, name.length) <= MAX_NAME_CHARS;
};

const isNamedFile = (v: unknown): v is { id: string; name: string; size: number } => {
  const { id, name, size } = (v ?? {}) as Record<string, unknown>;
  return isUuid(id) && isFileName(name) && isCount(size);
};

const isFormat = (v: unknown): v is NonNullable<Details["format"]>[number] => {
  const { type, start, end } = (v ?? {}) as Record<string, unknown>;
  return FORMATS.some((f) => f === type) && isCount(start) && isCount(end) && start < end;
};

function parseDetails(value: unknown): Required<Details> | null {
  const { reply_to, mentions, files = [], format = [] } = (value ?? {}) as Record<string, unknown>;
  if (!Array.isArray(format) || format.length > MAX_FORMAT || !format.every(isFormat)) return null;
  if (!Array.isArray(files) || !files.every(isNamedFile) || !isUuidList(files.map((f) => f.id), MAX_FILES)) return null;
  if (reply_to !== null && !isUuid(reply_to)) return null;
  if (!Array.isArray(mentions) || mentions.length > MAX_MENTIONS || !mentions.every(isMention)) return null;
  return { reply_to, mentions: mentions.map(({ id, name }) => ({ id, name })), files: files.map(({ id, name, size }) => ({ id, name, size })), format: format.map(({ type, start, end }) => ({ type, start, end })) };
}

function parseSealed(id: string, body: string, { device_id, epoch }: Record<string, unknown>, files: string[]): Draft | Response {
  if (!isBase64(body) || !isUuid(device_id) || !isCount(epoch)) return fail("invalid");
  return { id, encrypted: true, body, details: null, device_id, epoch, files };
}

export function parseDraft(input: Record<string, unknown>): Draft | Response {
  const { id, encrypted, body, details, files = [] } = input;
  if (!isUuid(id) || typeof encrypted !== "boolean" || typeof body !== "string" || !isUuidList(files, MAX_FILES)) return fail("invalid");
  if (new TextEncoder().encode(body).byteLength > MAX_BODY_BYTES) return fail("too_large");
  if (encrypted) return parseSealed(id, body, input, files);
  const parsed = parseDetails(details);
  return parsed && (body.trim() || parsed.files.length) ? { id, encrypted, body, details: parsed, device_id: null, epoch: null, files: parsed.files.map((f) => f.id) } : fail("invalid");
}

export function parseReaction(id: string, input: Record<string, unknown>): Draft | Response {
  const { encrypted, body } = input;
  if (typeof encrypted !== "boolean" || typeof body !== "string" || body.length > MAX_REACTION_CHARS) return fail("invalid");
  if (encrypted) return parseSealed(id, body, input, []);
  const content = parseObject(body);
  return !(content instanceof Response) && Array.isArray(content.emoji) ? { id, encrypted, body, details: null, device_id: null, epoch: null, files: [] } : fail("invalid");
}
