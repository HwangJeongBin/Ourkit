import { sql } from "drizzle-orm";
import { createApp } from "../src/app";
import type { KakaoClient } from "../src/auth/kakao";
import { loadConfig } from "../src/config";
import { createDb, sharedDatabase } from "../src/db/client";
import { nodeClientIp } from "../src/lib/client-ip";
import { noLiveHub } from "../src/lib/live";
import { createMemoryPhotoStore } from "../src/lib/photo-store";
import type { PushMessage, PushResult, PushSender } from "../src/lib/push";
import { createMemoryRateLimiter } from "../src/lib/rate-limit";
import type { Deps } from "../src/types";
import { TEST_DATABASE_URL } from "./db-url";

const { db, close } = createDb(TEST_DATABASE_URL, { max: 20 });
export { db };

export const WEB = "http://localhost:5173";
export const API = "http://localhost:8787";

export async function resetDb() {
  await db.execute(
    sql`TRUNCATE users, auth_identities, sessions, spaces, space_members, space_invites,
      apps, app_editors, app_links, link_participants, app_kv, app_records,
      app_html_versions, app_reports, tickets, push_devices, push_mutes, push_sent, events, error_reports,
      deploys, error_groups, request_stats, incidents, observe_runs CASCADE`,
  );
}

export const closeTestDb = () => close();

export function testConfig(env: Record<string, string> = {}) {
  return loadConfig({
    NODE_ENV: "test",
    DATABASE_URL: TEST_DATABASE_URL,
    API_ORIGIN: API,
    WEB_ORIGIN: WEB,
    DEV_LOGIN: "1",
    ...env,
  });
}

/** 테스트에서 시간을 앞으로 돌릴 수 있는 시계. */
export function createClock(start = new Date("2026-12-03T00:00:00Z")) {
  let t = start.getTime();
  return {
    // 실제처럼 호출할 때마다 1ms 씩 흐르게 해 동시각(joined_at 동률) 문제를 피합니다.
    now: () => new Date(t++),
    advanceDays: (d: number) => {
      t += d * 24 * 60 * 60 * 1000;
    },
    advanceMs: (ms: number) => {
      t += ms;
    },
  };
}

export type TestApp = ReturnType<typeof createTestApp>;

export function createTestApp(
  opts: {
    kakao?: KakaoClient | null;
    env?: Record<string, string>;
    /** 일부 의존성만 바꿔 끼울 때(예: 쿼리 수를 세는 DB, 변경 알림 기록) */
    deps?: Partial<Deps>;
  } = {},
) {
  const clock = createClock();
  const config = testConfig(opts.env);
  // 응답 뒤 작업(waitUntil)을 모아 두었다가 t.settle() 로 기다립니다(알림 보내기 확인용).
  const pending: Promise<unknown>[] = [];
  const executionCtx = {
    waitUntil: (p: Promise<unknown>) => {
      pending.push(p);
    },
    passThroughOnException: () => {},
    props: {},
  };
  const app = createApp({
    database: sharedDatabase(db),
    config,
    kakao: opts.kakao ?? null,
    now: clock.now,
    rateLimiter: createMemoryRateLimiter(clock.now),
    clientIp: nodeClientIp(config.trustProxyHeader),
    live: noLiveHub,
    photos: createMemoryPhotoStore(),
    opsAlert: null,
    push: null,
    shooter: null,
    ...opts.deps,
  });
  const request = app.request;
  app.request = (input, init, env, ctx) => request(input, init, env, ctx ?? executionCtx);
  const settle = async () => {
    while (pending.length > 0) await Promise.all(pending.splice(0));
  };
  return { app, clock, config, settle };
}

/** 보낸 알림을 기록하는 가짜 FCM. gone 에 넣은 토큰은 "없는 기기"로 응답합니다. */
export function fakePush() {
  const sent: { token: string; msg: PushMessage }[] = [];
  const gone = new Set<string>();
  const sender: PushSender = {
    async send(token, _platform, msg): Promise<PushResult> {
      if (gone.has(token)) return "gone";
      sent.push({ token, msg });
      return "ok";
    },
  };
  return { sender, sent, gone };
}

export type AuthMode = "cookie" | "bearer";

/** 로그인한 사용자 한 명. 쿠키 모드는 웹 브라우저, bearer 모드는 네이티브 앱처럼 요청합니다. */
export interface Agent {
  name: string;
  userId: string;
  mode: AuthMode;
  headers: Record<string, string>;
}

export function cookieFrom(res: Response, name: string): string | null {
  for (const line of res.headers.getSetCookie()) {
    const [pair] = line.split(";");
    const idx = pair?.indexOf("=") ?? -1;
    if (pair && idx > 0 && pair.slice(0, idx) === name)
      return decodeURIComponent(pair.slice(idx + 1));
  }
  return null;
}

/** 개발용 로그인. birthDate 를 빼면 성인으로 만들고, null 이면 생년월일을 비워 둡니다. */
export async function login(
  t: TestApp,
  name: string,
  mode: AuthMode = "cookie",
  birthDate?: string | null,
): Promise<Agent> {
  const res = await t.app.request("/v1/auth/dev-login", {
    method: "POST",
    headers: { "content-type": "application/json", origin: WEB },
    body: JSON.stringify({ name, mode: mode === "cookie" ? "cookie" : "token", birthDate }),
  });
  if (res.status !== 200) throw new Error(`dev-login 실패 ${res.status} ${await res.text()}`);
  const body = (await res.json()) as { user: { id: string }; sessionToken?: string };
  if (mode === "cookie") {
    const token = cookieFrom(res, "ok_session");
    if (!token) throw new Error("세션 쿠키 없음");
    return {
      name,
      userId: body.user.id,
      mode,
      headers: { cookie: `ok_session=${token}`, origin: WEB },
    };
  }
  if (!body.sessionToken) throw new Error("세션 토큰 없음");
  return {
    name,
    userId: body.user.id,
    mode,
    headers: { authorization: `Bearer ${body.sessionToken}` },
  };
}

export async function call(
  t: TestApp,
  who: Agent | null,
  method: string,
  path: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
) {
  const headers: Record<string, string> = { ...(who?.headers ?? {}), ...extraHeaders };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await t.app.request(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  // biome-ignore lint/suspicious/noExplicitAny: 테스트에서 응답 본문을 자유롭게 검사합니다.
  const json: any = text ? JSON.parse(text) : undefined;
  return { status: res.status, body: json, res };
}
