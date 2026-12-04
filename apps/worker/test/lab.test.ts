import { describe, expect, it } from "vitest";
import { labFrameCsp, labResponse } from "../src/lab";

describe("2-0 실행 실험 페이지", () => {
  it("격리 칸 응답은 헤더 CSP 로 sandbox 를 걸고 같은 출처를 주지 않음", () => {
    const res = labResponse("/run/lab/frame");
    const csp = res?.headers.get("content-security-policy") ?? "";
    expect(csp).toBe(labFrameCsp());
    expect(csp).toMatch(/^sandbox allow-scripts allow-forms allow-modals;/);
    expect(csp).not.toMatch(/allow-same-origin|allow-top-navigation|allow-popups/);
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("img-src data: blob: https:");
  });

  it("부모 화면의 iframe 도 같은 sandbox 값, 다른 경로는 건드리지 않음", async () => {
    const html = await labResponse("/run/lab")?.text();
    expect(html).toContain('sandbox="allow-scripts allow-forms allow-modals"');
    expect(labResponse("/run/abc")).toBeNull();
    expect(labResponse("/run/lab/x")).toBeNull();
  });
});
