import {
  type Database,
  type PhotoStore,
  PhotoStoreFullError,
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
    photoUpload: env.RL_PHOTO_UPLOAD,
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

/**
 * 사진 저장소: Workers KV(무료로 시작, 설계 11장). 이미지 종류는 메타데이터에 둡니다.
 * 하루 쓰기 한도를 넘기면 KV 가 오류를 내므로 PhotoStoreFullError 로 바꿔 사람용 말로 알립니다.
 */
export function kvPhotoStore(kv: KVNamespace | undefined): PhotoStore | null {
  if (!kv) return null;
  return {
    async put(key, p) {
      try {
        await kv.put(key, p.bytes, { metadata: { type: p.type } });
      } catch (e) {
        if (e instanceof Error && /limit/i.test(e.message))
          throw new PhotoStoreFullError(e.message);
        throw e;
      }
    },
    async get(key) {
      const r = await kv.getWithMetadata<{ type?: string }>(key, "arrayBuffer");
      if (!r.value) return null;
      return { bytes: new Uint8Array(r.value), type: r.metadata?.type ?? "image/jpeg" };
    },
    async delete(key) {
      await kv.delete(key);
    },
  };
}

/** Cloudflare 가 붙여 주는 실제 클라이언트 IP. 빈도 제한 키에만 쓰고 저장하지 않습니다. */
export const cfClientIp = (c: Context) => c.req.header("cf-connecting-ip") ?? "unknown";
