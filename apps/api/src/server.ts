import { serve } from "@hono/node-server";
import { createNodeDeps } from "./adapters/node";
import { createApp } from "./app";
import { loadConfig } from "./config";

// Node 런타임 진입점(로컬 개발). 배포는 apps/worker(Cloudflare Workers)가 같은 createApp 을 씁니다.
const config = loadConfig(process.env);
const { deps, close, handleUpgrade } = createNodeDeps(config);
const app = createApp(deps);

const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`[api] http://localhost:${info.port} (${config.env})`);
  if (config.devLogin) console.log("[api] 개발용 로그인(POST /v1/auth/dev-login) 켜짐");
  if (!deps.kakao) console.log("[api] KAKAO_REST_API_KEY 가 없어 카카오 로그인은 꺼져 있습니다");
});
// 실시간 연결(WebSocket): 평소 API 를 거쳐 권한을 확인한 뒤 메모리 허브에 붙습니다.
server.on("upgrade", (req, socket, head) => void handleUpgrade(app.fetch, req, socket, head));

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    server.close();
    void close().finally(() => process.exit(0));
  });
}
