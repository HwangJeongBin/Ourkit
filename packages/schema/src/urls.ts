/**
 * 고정 URL 형식 (영구 계약).
 * 나중에 유니버설 링크/앱 링크가 이 경로를 그대로 엽니다. 접두사는 절대 바꾸지 말고,
 * 새 기능은 새 접두사로, 옵션은 쿼리로 붙입니다. docs/decisions.md 참고.
 */
export const URL_PREFIX = {
  invite: "i",
  link: "l",
  space: "s",
  app: "a",
} as const;

/** base64url 22자(128bit) 토큰 형식. */
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;

function join(webOrigin: string, ...parts: string[]): string {
  return `${webOrigin.replace(/\/+$/, "")}/${parts.map(encodeURIComponent).join("/")}`;
}

export const webUrls = {
  invite: (webOrigin: string, token: string) => join(webOrigin, URL_PREFIX.invite, token),
  link: (webOrigin: string, token: string) => join(webOrigin, URL_PREFIX.link, token),
  space: (webOrigin: string, spaceId: string) => join(webOrigin, URL_PREFIX.space, spaceId),
  app: (webOrigin: string, appId: string) => join(webOrigin, URL_PREFIX.app, appId),
};
