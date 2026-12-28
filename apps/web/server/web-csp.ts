/**
 * 본 화면(HTML)의 CSP. 직접 만든 앱이 실행 칸(iframe) 자신을 외부 주소로 옮겨
 * (location.href = "https://…/?d=" + 입력 내용) 내용을 내보내지 못하게, iframe 이 갈 수 있는 곳을 실행 주소로 묶습니다.
 * iframe 의 이동과 리다이렉트는 실행 칸의 runCsp() 가 아니라 부모(본 화면)의 frame-src 가 정합니다.
 * 미리보기(srcdoc)는 주소를 불러오지 않아 이 목록과 상관없이 열립니다.
 *
 * vite.config.ts 도 바로 불러 쓰므로 이 파일은 다른 모듈을 import 하지 않습니다.
 */
export const CSP_HEADER = "content-security-policy";

/** runOrigin: 실행 칸을 여는 주소(RUN_ORIGIN). 없으면(로컬 개발) 실행 칸도 같은 주소라 'self'. */
export function webCsp(runOrigin?: string): string {
  return `frame-src ${runOrigin ? new URL(runOrigin).origin : "'self'"}`;
}

/** 정적 파일 응답 가운데 HTML 에만 CSP 를 붙입니다. 나머지는 그대로 돌려줍니다. */
export function withWebCsp(res: Response, runOrigin?: string): Response {
  if (!res.headers.get("content-type")?.startsWith("text/html")) return res;
  const out = new Response(res.body, res);
  out.headers.set(CSP_HEADER, webCsp(runOrigin));
  return out;
}
