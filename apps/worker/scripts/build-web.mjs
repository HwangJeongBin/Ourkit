// 배포용 화면 빌드. 화면과 API 가 같은 주소라 API 는 상대 경로(/v1)로 부르고, 개발용 로그인은 넣지 않습니다.
import { execSync } from "node:child_process";

execSync("pnpm --filter @ourkit/web build", {
  stdio: "inherit",
  env: { ...process.env, VITE_API_ORIGIN: "", VITE_DEV_LOGIN: "0" },
});
