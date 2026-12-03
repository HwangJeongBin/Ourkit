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
});

export interface Config {
  env: "development" | "test" | "production";
  port: number;
  databaseUrl: string;
  apiOrigin: string;
  webOrigin: string;
  /** 변경 요청에서 허용하는 Origin 목록 */
  allowedOrigins: string[];
  cookieDomain: string | undefined;
  cookieSecure: boolean;
  devLogin: boolean;
  kakao: { restApiKey: string; clientSecret: string | undefined; redirectUri: string } | null;
}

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

  const kakaoKey = emptyToUndef(env.KAKAO_REST_API_KEY);
  return {
    env: env.NODE_ENV,
    port: env.PORT,
    databaseUrl: env.DATABASE_URL,
    apiOrigin,
    webOrigin,
    allowedOrigins: [webOrigin, apiOrigin],
    cookieDomain: emptyToUndef(env.COOKIE_DOMAIN),
    cookieSecure: env.NODE_ENV === "production" || apiOrigin.startsWith("https://"),
    devLogin,
    kakao: kakaoKey
      ? {
          restApiKey: kakaoKey,
          clientSecret: emptyToUndef(env.KAKAO_CLIENT_SECRET),
          redirectUri: `${apiOrigin}/v1/auth/kakao/callback`,
        }
      : null,
  };
}
