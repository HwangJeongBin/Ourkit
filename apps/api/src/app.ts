import { Hono } from "hono";
import { cors } from "hono/cors";
import { authenticate, csrfGuard } from "./auth/middleware";
import { HttpError } from "./lib/http";
import { createObserver, noObserver } from "./lib/observe";
import { UNKNOWN_RELEASE, logUnhandled, routeOf } from "./lib/release";
import { appRoutes } from "./routes/apps";
import { authRoutes } from "./routes/auth";
import { errorReportRoutes } from "./routes/error-reports";
import { eventRoutes } from "./routes/events";
import { feedbackRoutes } from "./routes/feedback";
import { liveRoutes } from "./routes/live";
import { publicRoutes } from "./routes/public";
import { pushCryptoFor, pushRoutes } from "./routes/push";
import { spaceRoutes } from "./routes/spaces";
import { storeRoutes } from "./routes/store";
import type { AppEnv, Deps } from "./types";

export function createApp(deps: Deps) {
  const app = new Hono<AppEnv>();
  const release = deps.release ?? UNKNOWN_RELEASE;
  const observer = deps.observe ? createObserver(deps, release) : noObserver();

  app.onError((err, c) => {
    if (err instanceof HttpError) {
      return c.json({ error: { code: err.code, message: err.message } }, err.status);
    }
    const route = routeOf(c);
    const { shape } = observer.error(c, "api", err, route);
    logUnhandled("api", release, err, {
      method: c.req.method,
      route,
      fingerprint: shape.fingerprint,
    });
    return c.json({ error: { code: "internal", message: "서버 오류가 발생했습니다." } }, 500);
  });

  app.notFound((c) => c.json({ error: { code: "not_found", message: "찾을 수 없습니다." } }, 404));

  // 쿠키(credentials)는 웹 출처에만 허용합니다. 앱 화면(Capacitor)은 같은 API 를 부르지만
  // Bearer 만 쓰므로 credentials 없이 허용합니다(설계 stage4 2장).
  const corsBase = {
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowHeaders: ["content-type", "authorization", "x-ourkit-participant"],
    maxAge: 600,
  };
  const webCors = cors({ ...corsBase, origin: deps.config.webOrigin, credentials: true });
  const appOrigins = new Set(deps.config.appOrigins);
  const appCors = cors({ ...corsBase, origin: (o) => (appOrigins.has(o) ? o : null) });
  app.use("*", (c, next) =>
    appOrigins.has(c.req.header("origin") ?? "") ? appCors(c, next) : webCors(c, next),
  );

  // release: 바깥 점검과 배포 확인에서 지금 도는 커밋을 봅니다(장애 설계 8.1). 짧은 sha 는 웹 번들에도 이미 공개돼 있습니다.
  app.get("/health", (c) => c.json({ ok: true, release: release.sha }));

  const v1 = new Hono<AppEnv>();
  // 요청 지표(장애 설계 5장). 응답 상태·걸린 시간을 재야 해서 맨 앞에 둡니다.
  v1.use("*", observer.requests);
  // 요청마다 DB 연결을 엽니다. 닫는 일은 응답을 막지 않도록, 런타임이 허락하면 응답 뒤로 미룹니다.
  v1.use("*", async (c, next) => {
    const session = deps.database.open();
    c.set("db", session.db);
    try {
      await next();
    } finally {
      const closing = session.close().catch((e) => console.error("[api] DB 연결 닫기 실패", e));
      try {
        c.executionCtx.waitUntil(closing);
      } catch {
        // executionCtx 가 없는 런타임(Node)은 기다릴 필요가 없습니다.
      }
    }
  });
  v1.use("*", csrfGuard(deps));
  v1.use("*", authenticate(deps));
  const pushCrypto = pushCryptoFor(deps);
  v1.route("/", authRoutes(deps));
  v1.route("/", spaceRoutes(deps, pushCrypto));
  v1.route("/", appRoutes(deps, pushCrypto));
  v1.route("/", pushRoutes(deps, pushCrypto));
  v1.route("/", liveRoutes(deps));
  v1.route("/", publicRoutes(deps));
  v1.route("/", eventRoutes(deps));
  v1.route("/", errorReportRoutes(deps));
  v1.route("/", feedbackRoutes(deps));
  v1.route("/", storeRoutes(deps));
  app.route("/v1", v1);

  return app;
}
