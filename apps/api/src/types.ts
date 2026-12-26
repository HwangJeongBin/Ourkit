import type { Context } from "hono";
import type { KakaoClient } from "./auth/kakao";
import type { Config } from "./config";
import type { Db } from "./db/client";
import type { LiveHub } from "./lib/live";
import type { OpsAlert } from "./lib/ops-alert";
import type { PhotoStore } from "./lib/photo-store";
import type { PushSender } from "./lib/push";
import type { RateLimiter } from "./lib/rate-limit";
import type { Release } from "./lib/release";
import type { Shooter } from "./lib/shooter";

/**
 * 요청 하나 동안 쓸 DB 연결. 런타임마다 연결을 다루는 방법이 달라 어댑터가 채웁니다.
 * - Node: 프로세스 하나가 공용 풀을 계속 씁니다(close 는 아무것도 하지 않음).
 * - Cloudflare Workers: 요청 사이에 소켓을 함께 쓸 수 없어 요청마다 Hyperdrive 로 새로 엽니다.
 */
export interface DbSession {
  db: Db;
  close(): Promise<void>;
}

export interface Database {
  open(): DbSession;
}

/**
 * API 가 바깥 세계에 기대는 것들. 런타임(Node, Cloudflare Workers 등)에 따라 달라지는 부분은
 * 모두 여기로 주입하고, 라우트·서비스 코드는 특정 런타임 API 를 직접 쓰지 않습니다.
 */
export interface Deps {
  database: Database;
  config: Config;
  kakao: KakaoClient | null;
  /** 테스트에서 시간을 고정하려고 주입합니다. */
  now: () => Date;
  rateLimiter: RateLimiter;
  /** 빈도 제한 키에만 쓰는 클라이언트 IP. 저장하지 않습니다. */
  clientIp: (c: Context) => string;
  /** 실시간(⑫): 앱 데이터 "바뀜" 알림과 방. 없는 환경은 noLiveHub(화면은 다시 불러오기). */
  live: LiveHub;
  /** 사진 바이트 저장소(설계 11장). 없으면 사진 API 는 503 입니다. */
  photos: PhotoStore | null;
  /** 운영자 알림(신고). 없으면 DB 에만 남깁니다. */
  opsAlert: OpsAlert | null;
  /** 휴대폰 알림 보내기(4-3). 없으면 기기 등록·설정은 되고 보내지만 않습니다. */
  push: PushSender | null;
  /** 스토어 앱 첫 화면 찍기(Browser Run). 없으면 썸네일 없이 이모지 카드로 게시합니다. */
  shooter: Shooter | null;
  /** 실행 중인 배포 버전(git sha·Cloudflare 버전 id). 오류 로그와 /health 에 붙입니다. 없으면 unknown */
  release?: Release;
  /** 장애 감지 신호(요청 지표·오류 묶음·판정)를 DB 에 남길지. 운영 Worker 만 켭니다(테스트·로컬은 끔). */
  observe?: boolean;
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
    /** 이 요청에서 쓰는 DB. /v1 아래에서만 있습니다. */
    db: Db;
  };
}
