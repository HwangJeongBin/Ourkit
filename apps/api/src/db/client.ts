import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import type { Database } from "../types";
import * as schema from "./schema";

export interface CreateDbOptions {
  /** 연결 수 상한. Workers 는 요청당 동시 연결 제한이 있어 작게 둡니다. */
  max?: number;
  /** 쿼리가 DB 로 나갈 때마다 불립니다. 테스트에서 왕복 횟수를 세는 데 씁니다. */
  onQuery?: (query: string) => void;
}

/** Node 와 Workers(nodejs_compat) 양쪽에서 동작합니다. */
export function createDb(databaseUrl: string, opts: CreateDbOptions = {}) {
  const sqlClient = postgres(databaseUrl, {
    max: opts.max ?? 10,
    onnotice: () => {},
    // 배열 타입을 쓰지 않으므로, 연결마다 타입 목록을 읽어 오는 왕복 한 번을 없앱니다.
    fetch_types: false,
    debug: opts.onQuery ? (_conn, query) => opts.onQuery?.(query) : undefined,
  });
  const db = drizzle(sqlClient, { schema });
  return { db, close: () => sqlClient.end({ timeout: 5 }) };
}

export type Db = ReturnType<typeof createDb>["db"];
/** db 또는 트랜잭션 객체 */
export type DbOrTx = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

/** 공용 풀 하나를 모든 요청이 함께 쓰는 경우(Node 서버, 테스트). */
export function sharedDatabase(db: Db): Database {
  return { open: () => ({ db, close: async () => {} }) };
}
