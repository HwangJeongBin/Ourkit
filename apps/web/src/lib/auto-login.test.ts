import { describe, expect, it } from "vitest";
import { isKakaoInApp, shouldTryAutoLogin } from "./auto-login";

const KAKAO_UA =
  "Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 KAKAOTALK/10.4.5";
const SAFARI_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1";

describe("카카오톡 인앱 자동 로그인 판단", () => {
  it("인앱 브라우저 판별", () => {
    expect(isKakaoInApp(KAKAO_UA)).toBe(true);
    expect(isKakaoInApp(SAFARI_UA)).toBe(false);
  });

  it("인앱이고 아직 실패한 적 없으면 시도", () => {
    expect(shouldTryAutoLogin(KAKAO_UA, "")).toBe(true);
    expect(shouldTryAutoLogin(KAKAO_UA, "?next=%2Fi%2Fabc")).toBe(true);
  });

  it("자동 로그인이 한 번 실패했으면 다시 시도하지 않음 (무한 리다이렉트 방지)", () => {
    expect(shouldTryAutoLogin(KAKAO_UA, "?error=auto_login_failed")).toBe(false);
  });

  it("일반 브라우저에서는 시도하지 않음", () => {
    expect(shouldTryAutoLogin(SAFARI_UA, "")).toBe(false);
  });
});
