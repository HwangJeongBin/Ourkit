import {
  type Database,
  type RateLimiter,
  type RateRuleName,
  createDb,
  createMemoryRateLimiter,
} from "@ourkit/api";
import type { Context } from "hono";
import type { Env } from "./env";

/**
 * Hyperdrive 로 요청마다 새 연결을 엽니다. Workers 는 요청 사이에 소켓을 함께 쓸 수 없고,
 * 실제 연결 풀은 Hyperdrive 가 DB 가까이에서 유지합니다.
 * max 5: Workers 의 요청당 동시 연결 제한(6) 안쪽. prepare 는 Hyperdrive 가 지원합니다.
 */
export function hyperdriveDatabase(env: Env): Database {
  return {
    open() {
      const { db, close } = createDb(env.HYPERDRIVE.connectionString, { max: 5 });
      return { db, close };
    },
  };
}

/**
 * 규칙마다 Rate Limiting 바인딩 하나. 바인딩은 Cloudflare 위치마다 따로 세는 근사치라
 * 남용을 막는 용도로만 씁니다. 바인딩이 없으면 isolate 메모리로 셉니다(여러 isolate 면 느슨해짐).
 */
export function bindingRateLimiter(env: Env, now: () => Date): RateLimiter {
  const fallback = createMemoryRateLimiter(now);
  const bindings: Record<RateRuleName, RateLimit | undefined> = {
    join: env.RL_JOIN,
    participantWrite: env.RL_PARTICIPANT_WRITE,
    ipWrite: env.RL_IP_WRITE,
    secretTry: env.RL_SECRET_TRY,
  };
  return {
    async take(key, rule) {
      const b = bindings[rule];
      if (!b) return fallback.take(key, rule);
      const { success } = await b.limit({ key });
      return success;
    },
  };
}

/** Cloudflare 가 붙여 주는 실제 클라이언트 IP. 빈도 제한 키에만 쓰고 저장하지 않습니다. */
export const cfClientIp = (c: Context) => c.req.header("cf-connecting-ip") ?? "unknown";
