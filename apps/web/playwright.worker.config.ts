import { makeConfig } from "./playwright.config";

// 운영과 같은 구조(wrangler dev 하나로 화면·API)로 e2e 를 돌립니다.
export default makeConfig(true);
