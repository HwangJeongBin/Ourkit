import type { KakaoClient } from "./auth/kakao";
import type { Config } from "./config";
import type { Db } from "./db/client";
import type { RateLimiter } from "./lib/rate-limit";

export interface Deps {
  db: Db;
  config: Config;
  kakao: KakaoClient | null;
  /** 테스트에서 시간을 고정하려고 주입합니다. */
  now: () => Date;
  rateLimiter: RateLimiter;
}

export interface AuthInfo {
  userId: string;
  sessionId: string;
  /** 어떤 경로로 인증했는지. CSRF 검사는 cookie 일 때만 의미가 있습니다. */
  via: "cookie" | "bearer";
}

export interface AppEnv {
  Variables: {
    auth: AuthInfo | null;
  };
}
