import { execSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { type Plugin, loadEnv } from "vite";
import { configDefaults, defineConfig } from "vitest/config";
import { CSP_HEADER, webCsp } from "./server/web-csp";

/**
 * 개발 서버에서도 HTML 앱 실행 칸(/run/h/{ticket})을 운영과 같은 코드로 내보냅니다.
 * (운영은 apps/worker, Node 배포는 server/app.ts 가 같은 createWebCore 를 씁니다.)
 */
function runFramePlugin(): Plugin {
  return {
    name: "ourkit-run-frame",
    configureServer(server) {
      const env = loadEnv(server.config.mode, server.config.envDir ?? process.cwd(), "VITE_");
      const api = (
        process.env.VITE_API_ORIGIN ??
        env.VITE_API_ORIGIN ??
        "http://localhost:8787"
      ).replace(/\/$/, "");
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith("/run/h/")) return next();
        try {
          // 설정 파일은 Node 가 바로 읽어 TS 워크스페이스 패키지를 못 불러오므로 Vite 로 불러옵니다.
          const { createWebCore } = (await server.ssrLoadModule(
            "/server/core.ts",
          )) as typeof import("./server/core");
          const core = createWebCore({
            indexHtml: async () => "",
            requestApi: (path, init) => fetch(`${api}${path}`, init),
            publicOrigin: `http://${req.headers.host ?? "localhost:5173"}`,
          });
          const r = await core.request(req.url);
          res.statusCode = r.status;
          r.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(await r.text());
        } catch (e) {
          next(e);
        }
      });
    },
  };
}

/**
 * 본 화면 CSP(frame-src). 운영 웹은 서버가 응답 헤더로 붙이므로 여기서는 서버가 못 붙이는 곳만 맡습니다.
 * - 개발 서버: 화면 HTML 응답에 같은 헤더
 * - 웹 빌드: /assets/* 는 Worker 를 거치지 않는데, 없는 파일이면 화면 HTML 이 대신 나가므로 _headers 에
 * - 앱 빌드(--mode app): 화면 파일이 앱 안에 있어 서버 헤더가 없으므로 index.html 에 <meta> 로
 */
function webCspPlugin(): Plugin {
  let env: Record<string, string> = {};
  let outDir = "";
  let building = false;
  return {
    name: "ourkit-web-csp",
    configResolved(config) {
      env = config.env;
      outDir = join(config.root, config.build.outDir);
      building = config.command === "build";
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.headers.accept?.includes("text/html") && !req.url?.startsWith("/run/h/")) {
          res.setHeader(CSP_HEADER, webCsp(env.VITE_RUN_ORIGIN));
        }
        next();
      });
    },
    closeBundle() {
      if (!building || env.VITE_TARGET === "app") return;
      const rule = `\n/assets/*\n  ${CSP_HEADER}: ${webCsp(env.VITE_RUN_ORIGIN)}\n`;
      appendFileSync(join(outDir, "_headers"), rule);
    },
    transformIndexHtml() {
      if (env.VITE_TARGET !== "app") return;
      // 앱은 실행 주소가 없으면 운영 웹 주소에서 실행 칸을 엽니다(runner.tsx 의 runFrameSrc).
      const content = webCsp(env.VITE_RUN_ORIGIN || env.VITE_WEB_ORIGIN);
      return [
        {
          tag: "meta",
          attrs: { "http-equiv": "Content-Security-Policy", content },
          injectTo: "head-prepend",
        },
      ];
    },
  };
}

/** 사용 기록의 app_ver: 빌드한 커밋(짧은 해시). git 이 없으면 dev */
function appVersion(): string {
  if (process.env.VITE_APP_VER) return process.env.VITE_APP_VER;
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "dev";
  }
}

export default defineConfig({
  plugins: [react(), webCspPlugin(), runFramePlugin()],
  define: { "import.meta.env.VITE_APP_VER": JSON.stringify(appVersion()) },
  server: { port: 5173, strictPort: true },
  test: { exclude: [...configDefaults.exclude, "e2e/**"] },
});
