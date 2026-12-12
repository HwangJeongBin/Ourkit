import { describe, expect, it } from "vitest";
import { parseAppLink } from "./app-links";

const WEB = "https://ourkit.app";

describe("앱 링크", () => {
  it("본 주소의 초대·공유·앱 링크만 앱 안 경로로", () => {
    expect(parseAppLink("https://ourkit.app/i/abc_DEF-1", WEB)).toBe("/i/abc_DEF-1");
    expect(parseAppLink("https://ourkit.app/l/tok?x=1", WEB)).toBe("/l/tok?x=1");
    expect(parseAppLink("https://ourkit.app/a/3f2a-11", WEB)).toBe("/a/3f2a-11");
  });

  it("다른 주소·다른 경로·http 는 무시", () => {
    expect(parseAppLink("https://evil.example/l/tok", WEB)).toBeNull();
    expect(parseAppLink("http://ourkit.app/l/tok", WEB)).toBeNull();
    expect(parseAppLink("https://ourkit.app/me", WEB)).toBeNull();
    expect(parseAppLink("https://ourkit.app/l/tok/extra", WEB)).toBeNull();
    expect(parseAppLink("ourkit://auth?ticket=a", WEB)).toBeNull();
    expect(parseAppLink("https://ourkit.app/l/tok", "")).toBeNull();
    expect(parseAppLink("not a url", WEB)).toBeNull();
  });
});
