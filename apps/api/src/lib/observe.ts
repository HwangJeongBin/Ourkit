import type { Context, MiddlewareHandler } from "hono";
import type { DbOrTx } from "../db/client";
import {
  type ErrorShape,
  type ErrorWhere,
  RULES,
  claimDetectRun,
  createRequestStats,
  detectIncidents,
  errorShape,
  noteDeploy,
  recordError,
  writeRequestStats,
} from "../services/incidents";
import type { AppEnv, Deps } from "../types";
import type { Release } from "./release";
import { routeOf } from "./release";

/**
 * 장애 감지 신호 모으기(docs/incident-pipeline-design.md 5장). 요청·오류마다 DB 에 바로 쓰지 않고
 * - 요청: isolate 안에서 분 단위로 세었다가 분이 바뀌면 한 번에 더해 씁니다.
 * - 오류: 지문으로 묶어 건수만 올립니다(처리되지 않은 오류는 드물어 바로 씀).
 * - 판정: 5분 예약 작업을 따로 두지 않고, 지표를 쓰는 김에 5분에 한 번(전체에서 한 곳만) 돌립니다.
 *   예약 작업이 5분마다 DB 를 깨우면 쓰는 사람이 없을 때도 Neon 이 쉬지 못해 무료 컴퓨트 시간을 다 쓰기 때문입니다(6.4).
 * 쓰기는 응답을 막지 않도록 응답 뒤로 미루고(waitUntil), 실패해도 요청에는 영향이 없습니다.
 * DB 자체가 죽은 장애에서는 여기 기록이 빠지지만, 오류 로그(logUnhandled)는 그대로 남습니다.
 */
export function createObserver(deps: Pick<Deps, "database" | "now">, release: Release) {
  return realObserver(deps, release);
}

/** 꺼 두었을 때: 지문만 만들고 아무것도 쓰지 않습니다. */
export function noObserver(): Observer {
  return {
    requests: (_c, next) => next(),
    error: (_c, where, err, route) => ({
      shape: errorShape(where, err, route),
      done: Promise.resolve(),
    }),
  };
}

function realObserver(deps: Pick<Deps, "database" | "now">, release: Release) {
  const stats = createRequestStats();
  let deployNoted = false;
  /** 이 isolate 가 마지막으로 판정 차례를 물어본 때. 매 요청 DB 에 묻지 않으려고 */
  let detectAskedAt = Number.NEGATIVE_INFINITY;

  const persist = (c: Context | null, what: string, fn: (db: DbOrTx) => Promise<unknown>) => {
    const p = (async () => {
      const s = deps.database.open();
      try {
        await fn(s.db);
      } finally {
        await s.close();
      }
    })().catch((e) =>
      console.error({ message: `[observe] ${what} 기록 실패`, error: String(e).slice(0, 200) }),
    );
    try {
      c?.executionCtx.waitUntil(p);
    } catch {
      // executionCtx 가 없는 런타임(Node)은 그대로 흘려 둡니다.
    }
    return p;
  };

  /** /v1 요청 지표. DB 를 여는 미들웨어보다 앞에 둡니다. */
  const requests: MiddlewareHandler<AppEnv> = async (c, next) => {
    const started = Date.now();
    try {
      await next();
    } finally {
      const now = deps.now();
      stats.add(now, routeOf(c) ?? "(none)", release.sha, c.res.status, Date.now() - started);
      const due = stats.takeDue(now);
      const deploy = !deployNoted && release.versionId !== null;
      if (deploy) deployNoted = true;
      const detect = now.getTime() - detectAskedAt >= RULES.detectEveryMin * 60_000;
      if (detect) detectAskedAt = now.getTime();
      if (deploy || due.length > 0 || detect) {
        persist(c, "요청 지표", async (db) => {
          if (deploy) await noteDeploy(db, release, now);
          await writeRequestStats(db, due);
          if (detect && (await claimDetectRun(db, now))) await detectIncidents(db, now);
        });
      }
    }
  };

  /** 처리되지 않은 오류를 지문으로 묶어 셉니다. 만든 지문을 돌려줍니다(로그에 함께 남김). */
  const error = (
    c: Context | null,
    where: ErrorWhere,
    err: unknown,
    route: string | null,
  ): { shape: ErrorShape; done: Promise<unknown> } => {
    const shape = errorShape(where, err, route);
    const now = deps.now();
    return { shape, done: persist(c, "오류", (db) => recordError(db, shape, release, now)) };
  };

  return { requests, error };
}

export type Observer = ReturnType<typeof realObserver>;
