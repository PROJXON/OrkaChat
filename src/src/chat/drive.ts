import { importPKCS8, SignJWT } from "jose";

const API = "https://www.googleapis.com";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const FOLDER_TYPE = "application/vnd.google-apps.folder";
const EARLY_MS = 5 * 60 * 1000;
const FILE_FIELDS = "id,name,mimeType,trashed,driveId,parents,modifiedTime,hasAugmentedPermissions,owners(displayName)";
const PAGE = 1000;
const PERMISSION_PAGE = "100";

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  trashed: boolean;
  modifiedTime: string;
  driveId?: string;
  parents?: string[];
  hasAugmentedPermissions?: boolean;
  owners?: { displayName?: string }[];
}

interface Permission {
  id: string;
  role: string;
  permissionDetails?: { inherited: boolean }[];
}

export interface DriveSettings {
  driveId: string;
  driveKey: string;
}

export const driveSettings = (env: { DRIVE_ID?: string; DRIVE_KEY?: string }): DriveSettings => ({ driveId: env.DRIVE_ID?.trim() ?? "", driveKey: env.DRIVE_KEY ?? "" });

let token: { key: string; value: string; expires: number } | null = null;

async function checked(res: Response): Promise<Response> {
  if (!res.ok) throw new Error(`Google answered ${res.status}: ${(await res.text()).slice(0, 500)}`);
  return res;
}

export function accountOf(driveKey: string): { email: string; key: string } {
  let account: Record<string, unknown> | null = null;
  try {
    account = JSON.parse(driveKey) as Record<string, unknown> | null;
  } catch {
    account = null;
  }
  const { client_email: email, private_key: key } = account ?? {};
  if (typeof email !== "string" || typeof key !== "string") throw new Error("DRIVE_KEY is not a service account key");
  return { email, key };
}

async function accessToken(driveKey: string): Promise<string> {
  if (token?.key === driveKey && token.expires > Date.now()) return token.value;
  const { email, key } = accountOf(driveKey);
  const assertion = await new SignJWT({ scope: `${API}/auth/drive` })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(email)
    .setAudience(TOKEN_URL)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(await importPKCS8(key, "RS256"));
  const res = await checked(await fetch(TOKEN_URL, { method: "POST", body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }) }));
  const { access_token, expires_in } = (await res.json()) as { access_token: string; expires_in: number };
  token = { key: driveKey, value: access_token, expires: Date.now() + expires_in * 1000 - EARLY_MS };
  return access_token;
}

export function openDrive({ driveId, driveKey }: DriveSettings, callsLeft = Infinity) {
  if (!driveId || !driveKey) throw new Error("DRIVE_ID and DRIVE_KEY are not set");

  async function call(path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
    if (callsLeft-- <= 0) throw new Error("too many Google requests for one run");
    return fetch(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${await accessToken(driveKey)}`, ...(body ? { "content-type": "application/json" } : {}), ...headers },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }

  const idOf = async (res: Response): Promise<string> => ((await (await checked(res)).json()) as { id: string }).id;

  async function remove(id: string): Promise<void> {
    const res = await call(`/drive/v3/files/${encodeURIComponent(id)}?supportsAllDrives=true`, "DELETE");
    if (res.status !== 404) await checked(res);
  }

  return {
    remove,

    async share(id: string, email: string): Promise<string | null> {
      const query = new URLSearchParams({ supportsAllDrives: "true", sendNotificationEmail: "false", fields: "id" });
      const res = await call(`/drive/v3/files/${encodeURIComponent(id)}/permissions?${query}`, "POST", { type: "user", role: "writer", emailAddress: email });
      if (res.status === 400 && (await res.clone().text()).includes("invalidSharingRequest")) return null;
      return idOf(res);
    },

    async unshare(id: string, permissionId: string): Promise<void> {
      const res = await call(`/drive/v3/files/${encodeURIComponent(id)}/permissions/${encodeURIComponent(permissionId)}?supportsAllDrives=true`, "DELETE");
      if (res.status !== 404) await checked(res);
    },

    async permissions(id: string): Promise<{ id: string; role: string; direct: boolean }[]> {
      const found: Permission[] = [];
      let pageToken: string | undefined;
      do {
        const query = new URLSearchParams({
          supportsAllDrives: "true",
          pageSize: PERMISSION_PAGE,
          fields: "nextPageToken,permissions(id,role,permissionDetails(inherited))",
          ...(pageToken ? { pageToken } : {}),
        });
        const page = (await (await checked(await call(`/drive/v3/files/${encodeURIComponent(id)}/permissions?${query}`))).json()) as { permissions: Permission[]; nextPageToken?: string };
        found.push(...page.permissions);
        pageToken = page.nextPageToken;
      } while (pageToken);
      return found.map((p) => ({ id: p.id, role: p.role, direct: !!p.permissionDetails?.some((d) => !d.inherited) }));
    },

    async toPdf(id: string, googleType: string): Promise<ArrayBuffer> {
      const copy = await idOf(await call(`/drive/v3/files/${encodeURIComponent(id)}/copy?supportsAllDrives=true&fields=id`, "POST", { name: `Preview of ${id}`, mimeType: googleType, parents: [driveId] }));
      try {
        return await (await checked(await call(`/drive/v3/files/${encodeURIComponent(copy)}/export?mimeType=application/pdf`))).arrayBuffer();
      } finally {
        await remove(copy).catch((err: unknown) => console.error("could not remove a preview copy:", err));
      }
    },

    createFolder: async (name: string): Promise<string> =>
      idOf(await call("/drive/v3/files?supportsAllDrives=true&fields=id", "POST", { name, mimeType: FOLDER_TYPE, parents: [driveId] })),

    async upload(folderId: string, name: string, data: ArrayBuffer, type = "application/octet-stream"): Promise<string> {
      const started = await checked(
        await call("/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id", "POST", { name, mimeType: type, parents: [folderId] }, {
          "x-upload-content-type": type,
          "x-upload-content-length": String(data.byteLength),
        }),
      );
      const target = started.headers.get("location");
      if (!target) throw new Error("Google gave no upload address");
      return idOf(await fetch(target, { method: "PUT", headers: { "content-type": type }, body: data }));
    },

    download: async (id: string): Promise<Response> => checked(await call(`/drive/v3/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`)),

    async find(id: string): Promise<DriveFile | null> {
      const res = await call(`/drive/v3/files/${encodeURIComponent(id)}?${new URLSearchParams({ supportsAllDrives: "true", fields: FILE_FIELDS })}`);
      if (res.status !== 404) return (await checked(res)).json();
      await res.body?.cancel();
      return null;
    },

    async list(q: string, sharedDrive?: string, limit = Infinity): Promise<DriveFile[]> {
      const found: DriveFile[] = [];
      let pageToken: string | undefined;
      do {
        const query = new URLSearchParams({
          q,
          supportsAllDrives: "true",
          includeItemsFromAllDrives: "true",
          orderBy: "modifiedTime desc",
          pageSize: String(Math.min(limit, PAGE)),
          fields: `nextPageToken,files(${FILE_FIELDS})`,
          ...(sharedDrive ? { corpora: "drive", driveId: sharedDrive } : {}),
          ...(pageToken ? { pageToken } : {}),
        });
        const res = await call(`/drive/v3/files?${query}`);
        if (sharedDrive && !pageToken && (res.status === 403 || res.status === 404)) {
          await res.body?.cancel();
          return this.list(q, undefined, limit);
        }
        const page = (await (await checked(res)).json()) as { files: DriveFile[]; nextPageToken?: string };
        found.push(...page.files);
        pageToken = page.nextPageToken;
      } while (pageToken && found.length < limit);
      return found;
    },
  };
}
