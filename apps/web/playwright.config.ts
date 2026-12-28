import { defineConfig, devices } from "@playwright/test";

/**
 * 두 가지 대상으로 돌립니다. 어느 쪽이든 API 는 매번 빈 ourkit_e2e DB 로 시작합니다.
 * - 기본(node): API(8788, Node)와 vite 개발 서버(5174)를 따로 띄움. 개발 서버(5173·8787)와 겹치지 않는 포트
 * - e2e:worker(playwright.worker.config.ts): 운영과 같은 구조. 웹을 빌드하고 wrangler dev(8791) 하나로 화면·API 를 같은 주소에서 내보냄
 */
export function makeConfig(worker: boolean) {
  const ADMIN_DB =
    process.env.E2E_ADMIN_DATABASE_URL ?? "postgres://ourkit:ourkit@localhost:54329/ourkit";
  const E2E_DB = ADMIN_DB.replace(/\/[^/]+$/, "/ourkit_e2e");
  const WEB = worker ? "http://localhost:8791" : "http://localhost:5174";
  const API = "http://localhost:8788";
  // 운영처럼 실행 칸을 본 화면과 다른 주소에서 엽니다(같은 wrangler dev 를 다른 이름으로 부름).
  const RUN = "http://127.0.0.1:8791";

  const nodeServers = [
    {
      command: "pnpm --filter @ourkit/api e2e:server",
      url: `${API}/v1/templates`,
      timeout: 120_000,
      reuseExistingServer: false,
      stdout: "pipe" as const,
    },
    {
      command: "pnpm exec vite --port 5174 --strictPort",
      url: WEB,
      timeout: 120_000,
      reuseExistingServer: false,
      env: { VITE_API_ORIGIN: API, VITE_DEV_LOGIN: "1" },
    },
  ];

  // wrangler dev 는 routes(ourkit.app)가 있으면 요청 주소와 Origin 을 그 주소로 바꿔, 로컬 요청이 모두 출처 검사에 걸립니다.
  // infer-origin-from-routes=false 로 실제 로컬 주소를 그대로 씁니다.
  const workerServers = [
    {
      command: [
        "pnpm --filter @ourkit/api e2e:server --reset-only",
        "pnpm exec vite build",
        `pnpm --filter @ourkit/worker exec wrangler dev --port 8791 --ip 127.0.0.1 --show-interactive-dev-session=false --infer-origin-from-routes=false --var NODE_ENV:test --var API_ORIGIN:${WEB} --var WEB_ORIGIN:${WEB} --var RUN_ORIGIN:${RUN} --var DEV_LOGIN:1`,
      ].join(" && "),
      url: `${WEB}/v1/templates`,
      timeout: 180_000,
      reuseExistingServer: false,
      stdout: "pipe" as const,
      env: {
        // 화면과 API 가 같은 주소라 상대 경로로 부릅니다. 이 빌드는 개발용 로그인 버튼이 들어가므로 배포 전에 다시 빌드합니다.
        VITE_API_ORIGIN: "",
        VITE_RUN_ORIGIN: RUN,
        VITE_DEV_LOGIN: "1",
        CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: E2E_DB,
      },
    },
  ];

  return defineConfig({
    testDir: "e2e",
    // 격리 비교는 따로 돌립니다(playwright.isolation.config.ts)
    testIgnore: "isolation/**",
    // 두 사람(브라우저 2개)이 함께 쓰는 흐름이라 바쁜 PC 에서도 넉넉하게
    timeout: 120_000,
    expect: { timeout: 10_000 },
    fullyParallel: false,
    workers: 1,
    reporter: [["list"]],
    // 테스트 도우미가 API 를 바로 부를 때 쓰는 주소(e2e/helpers.ts)
    metadata: { apiOrigin: worker ? WEB : API, runOrigin: RUN },
    use: {
      baseURL: WEB,
      locale: "ko-KR",
      trace: "retain-on-failure",
      ...devices["Pixel 7"],
    },
    webServer: worker ? workerServers : nodeServers,
  });
}

export default makeConfig(process.env.E2E_TARGET === "worker");
