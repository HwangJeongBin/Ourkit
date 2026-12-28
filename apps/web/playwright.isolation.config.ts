import { makeConfig } from "./playwright.config";

// 격리 전후 공격 비교만 돌립니다(운영과 같은 구조의 로컬 서버). 계정·테스트 서버가 회차마다 따로라 함께 돌려도 섞이지 않습니다.
export default {
  ...makeConfig(true),
  testIgnore: [],
  testMatch: "isolation/*.spec.ts",
  fullyParallel: true,
  workers: 3,
  globalSetup: "./e2e/isolation/summary.ts",
};
