import { describe, expect, it } from "vitest";
import { TOKEN_PATTERN, webUrls } from "./urls";

describe("고정 URL 형식", () => {
  it("접두사가 바뀌지 않는다 (유니버설 링크 계약)", () => {
    const o = "https://ourkit.example";
    expect(webUrls.invite(o, "abc")).toBe("https://ourkit.example/i/abc");
    expect(webUrls.link(o, "abc")).toBe("https://ourkit.example/l/abc");
    expect(webUrls.space(o, "id1")).toBe("https://ourkit.example/s/id1");
    expect(webUrls.app(o, "id2")).toBe("https://ourkit.example/a/id2");
  });

  it("origin 끝의 슬래시를 정리한다", () => {
    expect(webUrls.invite("http://localhost:5173/", "t")).toBe("http://localhost:5173/i/t");
  });

  it("토큰 형식은 base64url 22자", () => {
    expect(TOKEN_PATTERN.test("AbCdEfGhIjKlMnOpQrSt_-")).toBe(true);
    expect(TOKEN_PATTERN.test("short")).toBe(false);
    expect(TOKEN_PATTERN.test("AbCdEfGhIjKlMnOpQrSt+/")).toBe(false);
  });
});
