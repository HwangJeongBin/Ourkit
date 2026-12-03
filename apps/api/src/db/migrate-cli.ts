import { runMigrations } from "./migrate";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL 이 없습니다. apps/api/.env 를 확인하세요.");
  process.exit(1);
}
await runMigrations(url);
console.log("마이그레이션 완료");
