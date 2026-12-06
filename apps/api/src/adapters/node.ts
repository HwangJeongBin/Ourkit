import { createKakaoClient } from "../auth/kakao";
import type { Config } from "../config";
import { createDb, sharedDatabase } from "../db/client";
import { noopChangeFeed } from "../lib/changes";
import { nodeClientIp } from "../lib/client-ip";
import { createMemoryPhotoStore } from "../lib/photo-store";
import { createMemoryRateLimiter } from "../lib/rate-limit";
import type { Deps } from "../types";

/** Node 서버(개발, e2e, 직접 띄우는 경우)용 의존성. DB 는 프로세스 하나가 공용 풀을 씁니다. */
export function createNodeDeps(config: Config, opts: { now?: () => Date } = {}) {
  const { db, close } = createDb(config.databaseUrl);
  const now = opts.now ?? (() => new Date());
  const deps: Deps = {
    database: sharedDatabase(db),
    config,
    kakao: config.kakao ? createKakaoClient(config.kakao) : null,
    now,
    rateLimiter: createMemoryRateLimiter(now),
    clientIp: nodeClientIp(config.trustProxyHeader),
    changes: noopChangeFeed,
    photos: createMemoryPhotoStore(),
  };
  return { deps, close };
}
