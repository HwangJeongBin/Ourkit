import { APP_ORIGINS } from "@ourkit/schema";
import { z } from "zod";

const Env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(8787),
  DATABASE_URL: z.string().min(1),
  API_ORIGIN: z.string().url(),
  WEB_ORIGIN: z.string().url(),
  COOKIE_DOMAIN: z.string().optional(),
  DEV_LOGIN: z.enum(["0", "1"]).default("0"),
  KAKAO_REST_API_KEY: z.string().optional(),
  KAKAO_CLIENT_SECRET: z.string().optional(),
  /** HTML 앱 실행 표(2단계) 서명 키. 운영에서는 32자 이상 필수(`wrangler secret put RUN_TICKET_SECRET`). */
  RUN_TICKET_SECRET: z.string().optional(),
  /** 프록시가 넣어 주는 클라이언트 IP 헤더 이름(예: fly-client-ip). 비우면 소켓 주소를 씁니다. */
  TRUST_PROXY_HEADER: z.string().optional(),
  /** 신고 알림을 받을 디스코드 웹훅 주소(비밀 값). 비우면 알림 없이 DB 에만 남깁니다. */
  REPORT_WEBHOOK_URL: z.string().optional(),
  /** 휴대폰 알림(4-3) Firebase 서비스 계정 키 JSON(비밀 값). 비우면 알림을 보내지 않습니다. */
  FCM_SERVICE_ACCOUNT: z.string().optional(),
  /** 스토어 심사용 로그인 코드(비밀 값, 24자 이상). 비우면 심사용 로그인은 없습니다(404). */
  REVIEW_LOGIN_CODE: z.string().optional(),
  /** 운영자 계정 id(쉼표로 여럿). 스토어 검수함(/v1/admin)을 씀. 개발·테스트에서만 "*"(모두) */
  ADMIN_USER_IDS: z.string().optional(),
});

export interface Config {
  env: "development" | "test" | "production";
  port: number;
  databaseUrl: string;
  apiOrigin: string;
  webOrigin: string;
  /** 변경 요청에서 허용하는 Origin 목록(쿠키를 믿는 출처) */
  allowedOrigins: string[];
  /** 네이티브 앱(Capacitor) 화면의 출처. Bearer 만 쓰고 쿠키는 보지 않습니다. */
  appOrigins: readonly string[];
  cookieDomain: string | undefined;
  cookieSecure: boolean;
  devLogin: boolean;
  trustProxyHeader: string | undefined;
  kakao: { restApiKey: string; clientSecret: string | undefined; redirectUri: string } | null;
  /** 실행 표 서명 키 */
  runTicketSecret: string;
  /** 신고 알림 웹훅 주소. 없으면 null */
  reportWebhookUrl: string | null;
  /** FCM 서비스 계정 키 JSON. 없으면 null(알림 안 보냄) */
  fcmServiceAccount: string | null;
  /** 심사용 로그인 코드. 없으면 null */
  reviewLoginCode: string | null;
  /** 운영자 계정 id. "*" 는 개발·테스트에서 모두 운영자 */
  adminUserIds: readonly string[];
}

export { APP_ORIGINS };

/** 개발·테스트 전용 서명 키. 운영에서는 쓸 수 없습니다. */
const DEV_RUN_TICKET_SECRET = "ourkit-dev-run-ticket-secret-not-for-production";

const trimSlash = (s: string) => s.replace(/\/+$/, "");
const emptyToUndef = (s: string | undefined) => (s && s.trim() !== "" ? s.trim() : undefined);

export function loadConfig(source: Record<string, string | undefined>): Config {
  const env = Env.parse(source);
  const apiOrigin = trimSlash(env.API_ORIGIN);
  const webOrigin = trimSlash(env.WEB_ORIGIN);
  const devLogin = env.DEV_LOGIN === "1";

  if (env.NODE_ENV === "production" && devLogin) {
    throw new Error("DEV_LOGIN=1 은 운영 환경(NODE_ENV=production)에서 사용할 수 없습니다.");
  }

  const runTicketSecret = emptyToUndef(env.RUN_TICKET_SECRET);
  if (env.NODE_ENV === "production" && (!runTicketSecret || runTicketSecret.length < 32)) {
    throw new Error("운영 환경에서는 RUN_TICKET_SECRET(32자 이상)이 필요합니다.");
  }

  const reviewLoginCode = emptyToUndef(env.REVIEW_LOGIN_CODE) ?? null;
  if (reviewLoginCode && reviewLoginCode.length < 24) {
    throw new Error("REVIEW_LOGIN_CODE 는 24자 이상이어야 합니다.");
  }

  const adminUserIds = (emptyToUndef(env.ADMIN_USER_IDS) ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (env.NODE_ENV === "production" && adminUserIds.includes("*")) {
    throw new Error('운영 환경에서는 ADMIN_USER_IDS 에 "*" 를 쓸 수 없습니다.');
  }

  const kakaoKey = emptyToUndef(env.KAKAO_REST_API_KEY);
  return {
    env: env.NODE_ENV,
    port: env.PORT,
    databaseUrl: env.DATABASE_URL,
    apiOrigin,
    webOrigin,
    allowedOrigins: [webOrigin, apiOrigin],
    appOrigins: APP_ORIGINS.filter((o) => o !== webOrigin && o !== apiOrigin),
    cookieDomain: emptyToUndef(env.COOKIE_DOMAIN),
    cookieSecure: env.NODE_ENV === "production" || apiOrigin.startsWith("https://"),
    devLogin,
    trustProxyHeader: emptyToUndef(env.TRUST_PROXY_HEADER)?.toLowerCase(),
    kakao: kakaoKey
      ? {
          restApiKey: kakaoKey,
          clientSecret: emptyToUndef(env.KAKAO_CLIENT_SECRET),
          redirectUri: `${apiOrigin}/v1/auth/kakao/callback`,
        }
      : null,
    runTicketSecret: runTicketSecret ?? DEV_RUN_TICKET_SECRET,
    reportWebhookUrl: emptyToUndef(env.REPORT_WEBHOOK_URL) ?? null,
    fcmServiceAccount: emptyToUndef(env.FCM_SERVICE_ACCOUNT) ?? null,
    reviewLoginCode,
    adminUserIds,
  };
}
