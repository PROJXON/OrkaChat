import type { AuthEnv } from "./auth/config";
import type { ChatObjects } from "./chat/objects";

export interface Env extends AuthEnv, ChatObjects {
  DB: D1Database;
  PIN_PEPPER?: string;
}
