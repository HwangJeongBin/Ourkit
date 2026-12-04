/**
 * 배포 빌드 뒤 dist/index.html 에 홈용 OG 태그를 넣습니다(홈은 Worker 를 거치지 않는 정적 파일).
 *   tsx scripts/home-og.ts https://ourkit.example.com
 * apps/worker/scripts/build-web.mjs 가 wrangler.jsonc 의 WEB_ORIGIN 으로 부릅니다.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { homeOgHtml } from "../server/og";

const site = process.argv[2];
if (!site || !/^https?:\/\/[^/]+\/?$/.test(site)) {
  console.error("사용법: tsx scripts/home-og.ts <웹 주소, 예: https://ourkit.example.com>");
  process.exit(1);
}
const file = fileURLToPath(new URL("../dist/index.html", import.meta.url));
writeFileSync(file, homeOgHtml(readFileSync(file, "utf8"), site));
console.log(`홈 OG 태그를 넣었습니다: ${site}`);
