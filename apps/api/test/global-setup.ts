import { runMigrations } from "../src/db/migrate";
import { TEST_DATABASE_URL } from "./db-url";

export default async function setup() {
  try {
    await runMigrations(TEST_DATABASE_URL);
  } catch (e) {
    console.error(
      "\n테스트 DB 에 연결할 수 없습니다. 먼저 `pnpm db:up` 으로 Postgres 를 띄워 주세요.\n",
    );
    throw e;
  }
}
