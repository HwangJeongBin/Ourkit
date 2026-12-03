/** 카카오톡 인앱 브라우저 판별 (User-Agent 에 KAKAOTALK 포함). */
export const isKakaoInApp = (ua: string) => /KAKAOTALK/i.test(ua);

/**
 * 로그인이 필요한 화면에서 카카오 자동 로그인(prompt=none)을 시도할지 정합니다.
 * 한 번 실패하면(error=auto_login_failed) 다시 시도하지 않아 리다이렉트가 반복되지 않습니다.
 */
export function shouldTryAutoLogin(ua: string, search: string): boolean {
  if (!isKakaoInApp(ua)) return false;
  const error = new URLSearchParams(search).get("error");
  return error === null;
}
