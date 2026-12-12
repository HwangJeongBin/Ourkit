// 배포용 화면 빌드. 화면과 API 가 같은 주소라 API 는 상대 경로(/v1)로 부르고, 개발용 로그인은 넣지 않습니다.
// 홈("/")은 Worker 를 거치지 않는 정적 파일이라 OG 태그를 빌드 때 넣습니다(주소는 wrangler.jsonc 의 WEB_ORIGIN).
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const wrangler = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
const webOrigin = wrangler.match(/"WEB_ORIGIN":\s*"([^"]+)"/)?.[1];
if (!webOrigin) throw new Error("wrangler.jsonc 에서 WEB_ORIGIN 을 찾지 못했습니다.");
// 직접 만든 앱 실행 칸은 별도 주소에서 엽니다(4-4). 없으면 같은 주소.
const runOrigin = wrangler.match(/"RUN_ORIGIN":\s*"([^"]+)"/)?.[1] ?? "";

execSync("pnpm --filter @ourkit/web build", {
  stdio: "inherit",
  env: { ...process.env, VITE_API_ORIGIN: "", VITE_RUN_ORIGIN: runOrigin, VITE_DEV_LOGIN: "0" },
});
execSync(`pnpm --filter @ourkit/web exec tsx scripts/home-og.ts ${webOrigin}`, {
  stdio: "inherit",
});
