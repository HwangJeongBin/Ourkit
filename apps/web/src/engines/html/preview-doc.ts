import { bootstrapScript, injectBootstrap, runCsp } from "../../../server/run";

/**
 * 올리기 전 미리보기 문서(iframe srcdoc). 운영 실행 칸(/run/h)과 같은 연결 코드·보안 규칙을 씁니다.
 * - 격리: iframe sandbox(RUN_SANDBOX)로 출처 없는 칸에서 실행(부모 쿠키·저장소에 닿지 못함)
 * - 보안 규칙: <meta> CSP 로 같은 규칙을 겁니다. sandbox 지시어는 <meta> 에서 쓸 수 없어 뺍니다.
 *   <meta> CSP 는 규칙을 더할 수만 있어서 사용자 HTML 이 뒤에 넣은 <meta> 로는 풀 수 없습니다.
 * - 연결 다리 호출은 부모가 메모리 저장소로 처리합니다(preview-data.ts).
 */
export function previewCsp(): string {
  return runCsp()
    .split("; ")
    .filter((d) => !d.startsWith("sandbox"))
    .join("; ");
}

export function previewDocument(html: string, title: string, parentOrigin: string): string {
  const csp = previewCsp().replace(/"/g, "&quot;");
  const script = bootstrapScript({ title, parentOrigin, local: {} });
  // injectBootstrap 이 <head> 맨 앞에 넣는 태그보다도 앞에 CSP 를 둡니다.
  const withBoot = injectBootstrap(html, script);
  const boot = withBoot.indexOf("<meta charset");
  const meta = `<meta http-equiv="Content-Security-Policy" content="${csp}">`;
  return boot < 0 ? meta + withBoot : withBoot.slice(0, boot) + meta + withBoot.slice(boot);
}
