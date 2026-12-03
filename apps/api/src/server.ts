import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { createKakaoClient } from "./auth/kakao";
import { loadConfig } from "./config";
import { createDb } from "./db/client";
import { createRateLimiter } from "./lib/rate-limit";

const config = loadConfig(process.env);
const { db, close } = createDb(config.databaseUrl);
const kakao = config.kakao ? createKakaoClient(config.kakao) : null;

const now = () => new Date();
const app = createApp({ db, config, kakao, now, rateLimiter: createRateLimiter(now) });

const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`[api] http://localhost:${info.port} (${config.env})`);
  if (config.devLogin) console.log("[api] 개발용 로그인(POST /v1/auth/dev-login) 켜짐");
  if (!kakao) console.log("[api] KAKAO_REST_API_KEY 가 없어 카카오 로그인은 꺼져 있습니다");
});

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    server.close();
    void close().finally(() => process.exit(0));
  });
}
