import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Miniflare } from "miniflare";

const MIGRATIONS = fileURLToPath(new URL("../migrations/", import.meta.url));

function splitSql(sql: string): string[] {
  return sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

async function migrate(db: D1Database): Promise<void> {
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) {
    await db.batch(splitSql(readFileSync(MIGRATIONS + file, "utf8")).map((s) => db.prepare(s)));
  }
}

export async function openTestDb(): Promise<{ db: D1Database; close: () => Promise<void> }> {
  const mf = new Miniflare({ modules: true, script: "export default { fetch() { return new Response(null); } };", d1Databases: ["DB"] });
  const db = (await mf.getD1Database("DB")) as unknown as D1Database;
  await migrate(db);
  return { db, close: () => mf.dispose() };
}
