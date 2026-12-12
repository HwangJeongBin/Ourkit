/**
 * 앱 링크(4-4, stage4-app-design 4장): 설치된 앱이 본 주소의 초대(/i/)·공유(/l/)·앱(/a/) 링크를 받으면
 * 같은 화면을 앱 안에서 엽니다. Android 는 AndroidManifest 의 autoVerify 와 /.well-known/assetlinks.json 으로 확인합니다.
 */
const APP_LINK_PATH = /^\/(i|l|a)\/[A-Za-z0-9_-]+\/?$/;

/** 본 주소의 앱 링크면 앱 안 경로(쿼리 포함), 아니면 null */
export function parseAppLink(url: string, webOrigin: string): string | null {
  if (!webOrigin) return null;
  let u: URL;
  let origin: URL;
  try {
    u = new URL(url);
    origin = new URL(webOrigin);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.host !== origin.host) return null;
  if (!APP_LINK_PATH.test(u.pathname)) return null;
  return `${u.pathname}${u.search}`;
}
