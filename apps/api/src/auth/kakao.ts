import type { Config } from "../config";

export interface KakaoProfile {
  id: string;
  nickname: string | null;
  profileImageUrl: string | null;
}

/** 카카오 API 호출부. 테스트에서는 가짜 구현을 주입합니다. */
export interface KakaoClient {
  authorizeUrl(params: { state: string; promptNone: boolean }): string;
  exchangeCode(code: string): Promise<{ accessToken: string }>;
  getProfile(accessToken: string): Promise<KakaoProfile>;
}

export class KakaoError extends Error {}

type FetchFn = typeof fetch;

/**
 * 문서: https://developers.kakao.com/docs/latest/ko/kakaologin/rest-api
 * - 인가 코드: GET https://kauth.kakao.com/oauth/authorize (prompt=none 이면 자동 로그인 시도,
 *   동의가 필요하면 redirect_uri 로 error=consent_required)
 * - 토큰: POST https://kauth.kakao.com/oauth/token (x-www-form-urlencoded)
 * - 사용자: GET https://kapi.kakao.com/v2/user/me
 */
export function createKakaoClient(
  kakao: NonNullable<Config["kakao"]>,
  fetchFn: FetchFn = fetch,
): KakaoClient {
  return {
    authorizeUrl({ state, promptNone }) {
      const q = new URLSearchParams({
        client_id: kakao.restApiKey,
        redirect_uri: kakao.redirectUri,
        response_type: "code",
        state,
      });
      if (promptNone) q.set("prompt", "none");
      return `https://kauth.kakao.com/oauth/authorize?${q}`;
    },

    async exchangeCode(code) {
      const body = new URLSearchParams({
        grant_type: "authorization_code",
        client_id: kakao.restApiKey,
        redirect_uri: kakao.redirectUri,
        code,
      });
      if (kakao.clientSecret) body.set("client_secret", kakao.clientSecret);
      const res = await fetchFn("https://kauth.kakao.com/oauth/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded;charset=utf-8" },
        body,
      });
      if (!res.ok) throw new KakaoError(`카카오 토큰 요청 실패: HTTP ${res.status}`);
      const json = (await res.json()) as { access_token?: unknown };
      if (typeof json.access_token !== "string") throw new KakaoError("access_token 없음");
      return { accessToken: json.access_token };
    },

    async getProfile(accessToken) {
      const res = await fetchFn("https://kapi.kakao.com/v2/user/me", {
        headers: { authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) throw new KakaoError(`카카오 사용자 정보 요청 실패: HTTP ${res.status}`);
      const json = (await res.json()) as {
        id?: unknown;
        kakao_account?: {
          profile?: {
            nickname?: unknown;
            profile_image_url?: unknown;
            thumbnail_image_url?: unknown;
          };
        };
      };
      if (typeof json.id !== "number" && typeof json.id !== "string") {
        throw new KakaoError("카카오 회원번호 없음");
      }
      const p = json.kakao_account?.profile;
      const str = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);
      return {
        id: String(json.id),
        nickname: str(p?.nickname),
        profileImageUrl: str(p?.thumbnail_image_url) ?? str(p?.profile_image_url),
      };
    },
  };
}

/** 카카오톡 인앱 브라우저 판별 (User-Agent 에 KAKAOTALK 포함). */
export const isKakaoInApp = (ua: string | undefined) => !!ua && /KAKAOTALK/i.test(ua);
