import { defineConfig, devices } from "@playwright/test";

// 개발 서버(5173·8787)와 겹치지 않게 e2e 전용 포트를 씁니다. API 는 매번 빈 ourkit_e2e DB 로 시작합니다.
const WEB = "http://localhost:5174";
const API = "http://localhost:8788";

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: WEB,
    locale: "ko-KR",
    trace: "retain-on-failure",
    ...devices["Pixel 7"],
  },
  webServer: [
    {
      command: "pnpm --filter @ourkit/api e2e:server",
      url: `${API}/v1/templates`,
      timeout: 120_000,
      reuseExistingServer: false,
      stdout: "pipe",
    },
    {
      command: "pnpm exec vite --port 5174 --strictPort",
      url: WEB,
      timeout: 120_000,
      reuseExistingServer: false,
      env: { VITE_API_ORIGIN: API, VITE_DEV_LOGIN: "1" },
    },
  ],
});
