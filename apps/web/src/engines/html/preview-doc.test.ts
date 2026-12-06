import { describe, expect, it } from "vitest";
import { runCsp } from "../../../server/run";
import { previewCsp, previewDocument } from "./preview-doc";

describe("previewDocument", () => {
  it("sandbox 지시어만 빼고 운영과 같은 CSP 를 씁니다", () => {
    expect(runCsp()).toContain("sandbox");
    expect(previewCsp()).not.toContain("sandbox");
    expect(previewCsp()).toContain("connect-src 'none'");
  });
  it("CSP <meta> 를 연결 코드·사용자 HTML 보다 앞에 둡니다", () => {
    const doc = previewDocument(
      '<html><head><meta http-equiv="Content-Security-Policy" content="default-src *"></head><body>hi</body></html>',
      "제목",
      "https://ourkit.test",
    );
    const ours = doc.indexOf(
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'',
    );
    const boot = doc.indexOf("<script");
    const theirs = doc.indexOf('content="default-src *"');
    expect(ours).toBeGreaterThanOrEqual(0);
    expect(ours).toBeLessThan(boot);
    expect(ours).toBeLessThan(theirs);
    expect(doc).toContain("hi");
  });
});
