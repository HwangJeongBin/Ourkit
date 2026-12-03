import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "./schema";

export function createDb(databaseUrl: string, opts: { max?: number } = {}) {
  const sqlClient = postgres(databaseUrl, { max: opts.max ?? 10, onnotice: () => {} });
  const db = drizzle(sqlClient, { schema });
  return { db, close: () => sqlClient.end({ timeout: 5 }) };
}

export type Db = ReturnType<typeof createDb>["db"];
/** db 또는 트랜잭션 객체 */
export type DbOrTx = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

export const MIGRATIONS_FOLDER = fileURLToPath(new URL("../../drizzle", import.meta.url));

export async function runMigrations(databaseUrl: string) {
  const { db, close } = createDb(databaseUrl, { max: 1 });
  try {
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  } finally {
    await close();
  }
}
