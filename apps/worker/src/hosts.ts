// 요청 주소(본 주소·실행 주소)와 경로로 어디서 처리할지 정합니다. Cloudflare 없이 테스트할 수 있게 따로 둡니다.

export const isApi = (path: string) => path === "/health" || path.startsWith("/v1/");
export const isWeb = (path: string) => path === "/healthz" || /^\/(l|i|p|run)\//.test(path);

export type HostRoute =
  | "api"
  | "web"
  | "assets"
  | "not_found"
  | { redirect: string; status: 301 | 302 };

/**
 * 주소가 둘입니다(4-4, 결정 2026-12-13).
 * - 본 주소(WEB_ORIGIN, ourkit.app): 화면·API·링크. 직접 만든 앱 실행 칸(/run/h)은 실행 주소로 넘깁니다.
 * - 실행 주소(RUN_ORIGIN, 옛 workers.dev 주소): 실행 칸만 냅니다. 이미 설치된 앱이 이 주소의 /v1 을
 *   부르므로 API 도 받되 쿠키는 떼어 Bearer 로만 씁니다. 카카오 로그인 시작과 화면·링크는 본 주소로 넘깁니다
 *   (예전에 보낸 초대·공유 링크도 이어짐).
 */
export function routeFor(
  url: URL,
  method: string,
  webOrigin: string,
  runOrigin?: string,
): HostRoute {
  const path = url.pathname;
  const run = runOrigin ? new URL(runOrigin) : null;
  const toWeb = (status: 301 | 302 = 301) => ({
    redirect: `${webOrigin.replace(/\/$/, "")}${path}${url.search}`,
    status,
  });
  if (run && url.host === run.host && url.host !== new URL(webOrigin).host) {
    if (path.startsWith("/run/h/")) return "web";
    if (path === "/v1/auth/kakao/start") return toWeb(302);
    if (isApi(path)) return "api";
    return method === "GET" || method === "HEAD" ? toWeb() : "not_found";
  }
  if (run && url.host === new URL(webOrigin).host && path.startsWith("/run/h/")) {
    return { redirect: `${run.origin}${path}${url.search}`, status: 302 };
  }
  if (isApi(path)) return "api";
  if (isWeb(path)) return "web";
  return "assets";
}
