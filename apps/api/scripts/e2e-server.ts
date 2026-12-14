/**
 * Playwright e2e 용 API 서버. 개발 DB 와 분리된 ourkit_e2e DB 를 비우고 마이그레이션한 뒤 8788 포트로 띄웁니다.
 * 웹 e2e 서버(5174)만 허용 출처로 둡니다.
 * --reset-only 를 주면 DB 만 준비하고 끝납니다(Workers e2e 가 wrangler dev 를 따로 띄울 때).
 */
import { serve } from "@hono/node-server";
import postgres from "postgres";
import { createNodeDeps } from "../src/adapters/node";
import { createApp } from "../src/app";
import { loadConfig } from "../src/config";
import { runMigrations } from "../src/db/migrate";

const ADMIN_URL =
  process.env.E2E_ADMIN_DATABASE_URL ?? "postgres://ourkit:ourkit@localhost:54329/ourkit";
const DB_NAME = "ourkit_e2e";
const url = new URL(ADMIN_URL);
url.pathname = `/${DB_NAME}`;
const E2E_URL = url.toString();

const admin = postgres(ADMIN_URL, { max: 1, onnotice: () => {} });
const exists = await admin`select 1 from pg_database where datname = ${DB_NAME}`;
if (exists.length === 0) await admin.unsafe(`create database ${DB_NAME}`);
await admin.end();

// 매번 빈 DB 에서 시작
const reset = postgres(E2E_URL, { max: 1, onnotice: () => {} });
await reset.unsafe(
  "drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;",
);
await reset.end();
await runMigrations(E2E_URL);
if (process.argv.includes("--reset-only")) {
  console.log(`[api:e2e] ${DB_NAME} 준비 완료`);
  process.exit(0);
}

const config = loadConfig({
  NODE_ENV: "test",
  PORT: process.env.E2E_API_PORT ?? "8788",
  DATABASE_URL: E2E_URL,
  API_ORIGIN: `http://localhost:${process.env.E2E_API_PORT ?? "8788"}`,
  WEB_ORIGIN: `http://localhost:${process.env.E2E_WEB_PORT ?? "5174"}`,
  DEV_LOGIN: "1",
  // 심사용 로그인 e2e 에서 씀(테스트 전용 값)
  REVIEW_LOGIN_CODE: "e2e-review-code-0123456789abcdef",
  ADMIN_USER_IDS: "*",
});
const { deps, handleUpgrade } = createNodeDeps(config);
const app = createApp({ ...deps, kakao: null });
const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`[api:e2e] http://localhost:${info.port}`);
});
server.on("upgrade", (req, socket, head) => void handleUpgrade(app.fetch, req, socket, head));
