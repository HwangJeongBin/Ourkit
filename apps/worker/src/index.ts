import {
  browserRunShooter,
  createApp,
  createKakaoClient,
  detectIncidents,
  discordWebhook,
  errorShape,
  fcmSender,
  loadConfig,
  logUnhandled,
  purgeDeleted,
  purgeObservability,
  recordError,
  releaseFromTag,
} from "@ourkit/api";
import { createWebCore } from "@ourkit/web/server/core";
import { withWebCsp } from "@ourkit/web/server/web-csp";
import {
  bindingRateLimiter,
  cfClientIp,
  doLiveHub,
  hyperdriveDatabase,
  kvPhotoStore,
} from "./adapters";
import type { Env } from "./env";
import { routeFor } from "./hosts";

export { AppLive } from "./live";

/**
 * Cloudflare Workers 어댑터. 화면과 API 를 한 주소에서 함께 내보냅니다.
 * - /v1/*, /health → API 앱(apps/api 의 createApp)
 * - /l/*, /i/*, /p/*, /run/*, /healthz → 웹 core(OG 미리보기). API 는 HTTP 를 거치지 않고 같은 Worker 안에서 호출
 * - 그 밖의 경로 → 정적 파일(wrangler.jsonc 의 assets, SPA 대체 포함). /assets/* 는 Worker 를 거치지 않습니다.
 * - 실행 주소(RUN_ORIGIN, 옛 workers.dev 주소) → routeForRunHost 참고
 * Cloudflare 전용 코드는 이 패키지에만 둡니다.
 */

type Api = ReturnType<typeof createApp>;

let cached: { env: Env; api: Api; origin: string } | null = null;

/** 지금 도는 배포 버전. 스크립트 없이 배포했거나 로컬이면 sha 는 unknown */
const releaseOf = (env: Env) =>
  releaseFromTag(env.CF_VERSION_METADATA?.tag, env.CF_VERSION_METADATA?.id);

/** isolate 하나에서 한 번만 만듭니다(설정 검증·라우터 구성). DB 연결은 요청마다 엽니다. */
function apiFor(env: Env) {
  if (cached?.env === env) return cached;
  const config = loadConfig({
    NODE_ENV: env.NODE_ENV,
    DATABASE_URL: env.HYPERDRIVE.connectionString,
    API_ORIGIN: env.API_ORIGIN,
    WEB_ORIGIN: env.WEB_ORIGIN,
    COOKIE_DOMAIN: env.COOKIE_DOMAIN,
    DEV_LOGIN: env.DEV_LOGIN,
    KAKAO_REST_API_KEY: env.KAKAO_REST_API_KEY,
    KAKAO_CLIENT_SECRET: env.KAKAO_CLIENT_SECRET,
    RUN_TICKET_SECRET: env.RUN_TICKET_SECRET,
    REPORT_WEBHOOK_URL: env.REPORT_WEBHOOK_URL,
    FCM_SERVICE_ACCOUNT: env.FCM_SERVICE_ACCOUNT,
    REVIEW_LOGIN_CODE: env.REVIEW_LOGIN_CODE,
    ADMIN_USER_IDS: env.ADMIN_USER_IDS,
  });
  const now = () => new Date();
  const api = createApp({
    database: hyperdriveDatabase(env),
    config,
    kakao: config.kakao ? createKakaoClient(config.kakao) : null,
    now,
    rateLimiter: bindingRateLimiter(env, now),
    clientIp: cfClientIp,
    live: doLiveHub(env.APP_LIVE),
    photos: kvPhotoStore(env.PHOTOS),
    opsAlert: config.reportWebhookUrl ? discordWebhook(config.reportWebhookUrl) : null,
    push: config.fcmServiceAccount ? fcmSender(config.fcmServiceAccount) : null,
    shooter: env.BROWSER ? browserRunShooter(env.BROWSER) : null,
    release: releaseOf(env),
    observe: true,
  });
  cached = { env, api, origin: config.apiOrigin.replace(/\/$/, "") };
  return cached;
}

let indexHtml: Promise<string> | null = null;
function readIndex(env: Env, url: URL) {
  // 배포 버전 안에서는 바뀌지 않으므로 isolate 에 한 번만 읽어 둡니다.
  indexHtml ??= env.ASSETS.fetch(new Request(new URL("/", url))).then((r) => {
    if (!r.ok) {
      indexHtml = null;
      throw new Error(`index.html 을 읽지 못했습니다(${r.status})`);
    }
    return r.text();
  });
  return indexHtml;
}

export default {
  async fetch(req, env, ctx): Promise<Response> {
    const url = new URL(req.url);
    const { api, origin } = apiFor(env);
    const route = routeFor(url, req.method, env.WEB_ORIGIN, env.RUN_ORIGIN);
    if (typeof route === "object") return Response.redirect(route.redirect, route.status);
    if (route === "not_found") return new Response("Not found", { status: 404 });
    if (route === "api") {
      if (
        env.RUN_ORIGIN &&
        url.host === new URL(env.RUN_ORIGIN).host &&
        req.headers.has("cookie")
      ) {
        const bare = new Request(req);
        bare.headers.delete("cookie");
        return api.fetch(bare, env, ctx);
      }
      return api.fetch(req, env, ctx);
    }
    if (route === "web") {
      const web = createWebCore({
        indexHtml: () => readIndex(env, url),
        requestApi: (path, init) =>
          Promise.resolve(api.fetch(new Request(`${origin}${path}`, init), env, ctx)),
        publicOrigin: env.WEB_ORIGIN,
        runOrigin: env.RUN_ORIGIN,
      });
      return web.fetch(req, env, ctx);
    }
    return withWebCsp(await env.ASSETS.fetch(req), env.RUN_ORIGIN);
  },

  /**
   * 하루 한 번(wrangler.jsonc 의 triggers): 지운 지 30일 지난 공간·앱·기록을 완전히 지우고(4-6),
   * 장애 판정을 한 번 돌려 잠잠해진 장애를 닫은 뒤, 오래된 장애 기록을 정리합니다(장애 설계 6.4).
   */
  async scheduled(_event, env, ctx) {
    const release = releaseOf(env);
    const { db, close } = hyperdriveDatabase(env).open();
    let job = "purgeDeleted";
    const work = async () => {
      console.log("purgeDeleted", JSON.stringify(await purgeDeleted(db, new Date())));
      job = "detectIncidents";
      console.log("detectIncidents", JSON.stringify(await detectIncidents(db, new Date())));
      job = "purgeObservability";
      console.log("purgeObservability", JSON.stringify(await purgeObservability(db, new Date())));
    };
    ctx.waitUntil(
      work()
        .catch(async (err) => {
          logUnhandled("cron", release, err, { job });
          await recordError(db, errorShape("cron", err, job), release, new Date()).catch(() => {});
        })
        .finally(close),
    );
  },
} satisfies ExportedHandler<Env>;
