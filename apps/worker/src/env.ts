import type { BrowserRunLike } from "@ourkit/api";

/** wrangler.jsonc 의 바인딩·변수와 맞춥니다. 비밀 값(KAKAO_*, RUN_TICKET_SECRET, REPORT_WEBHOOK_URL, FCM_SERVICE_ACCOUNT, REVIEW_LOGIN_CODE)은 `wrangler secret put` 으로 넣습니다. */
export interface Env {
  ASSETS: Fetcher;
  HYPERDRIVE: Hyperdrive;
  /** 빈도 제한 바인딩. 계정에서 쓸 수 없으면 비워 두고, 그때는 isolate 메모리로 셉니다. */
  RL_JOIN?: RateLimit;
  RL_PARTICIPANT_WRITE?: RateLimit;
  RL_IP_WRITE?: RateLimit;
  RL_SECRET_TRY?: RateLimit;
  RL_PHOTO_UPLOAD?: RateLimit;
  RL_REPORT?: RateLimit;
  RL_EVENTS?: RateLimit;
  /** 사진 저장소(설계 11장). 없으면 사진 API 는 503 */
  PHOTOS?: KVNamespace;
  /** 실시간 방(⑫). 앱마다 하나, 이름 = appId. 없으면 실시간 없이 돌아갑니다. */
  APP_LIVE?: DurableObjectNamespace;
  /** 스토어 앱 첫 화면 찍기(Browser Run, 무료 하루 10분). 없으면 썸네일 없이 게시 */
  BROWSER?: BrowserRunLike;
  /** 실행 중인 버전의 id·태그(태그 = git 짧은 sha, scripts/deploy.mjs 가 넣음). 장애 설계 8.1 */
  CF_VERSION_METADATA?: WorkerVersionMetadata;

  NODE_ENV: string;
  API_ORIGIN: string;
  WEB_ORIGIN: string;
  /** 직접 만든 앱 실행 칸만 내는 별도 주소(4-4). 비우면 실행 칸도 본 주소에서 냅니다. */
  RUN_ORIGIN?: string;
  COOKIE_DOMAIN?: string;
  DEV_LOGIN?: string;
  KAKAO_REST_API_KEY?: string;
  KAKAO_CLIENT_SECRET?: string;
  /** HTML 앱 실행 표 서명 키(운영 필수, 32자 이상) */
  RUN_TICKET_SECRET?: string;
  /** 신고 알림 디스코드 웹훅 주소(비밀 값, 없으면 알림 없음) */
  REPORT_WEBHOOK_URL?: string;
  /** 휴대폰 알림 Firebase 서비스 계정 키 JSON(비밀 값, 없으면 알림 안 보냄) */
  FCM_SERVICE_ACCOUNT?: string;
  /** 스토어 심사용 로그인 코드(비밀 값, 24자 이상, 없으면 심사용 로그인 없음) */
  REVIEW_LOGIN_CODE?: string;
  /** 운영자 계정 id(쉼표로 여럿, 비밀 값 아님). 스토어 검수함을 씀 */
  ADMIN_USER_IDS?: string;
}
