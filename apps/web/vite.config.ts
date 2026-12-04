import react from "@vitejs/plugin-react";
import { type Plugin, loadEnv } from "vite";
import { configDefaults, defineConfig } from "vitest/config";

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

export default defineConfig({
  plugins: [react(), runFramePlugin()],
  server: { port: 5173, strictPort: true },
  test: { exclude: [...configDefaults.exclude, "e2e/**"] },
});
