import { resolve } from "node:path";
import { serve } from "@hono/node-server";
import { createWebServer } from "./app";

const port = Number(process.env.PORT ?? 8080);
const app = createWebServer({
  distDir: resolve(process.env.DIST_DIR ?? "dist"),
  apiOrigin: process.env.API_INTERNAL_ORIGIN ?? process.env.API_ORIGIN ?? "http://localhost:8787",
  publicOrigin: process.env.WEB_ORIGIN ?? `http://localhost:${port}`,
  runOrigin: process.env.RUN_ORIGIN,
});
serve({ fetch: app.fetch, port }, () => console.log(`[web] http://localhost:${port}`));
