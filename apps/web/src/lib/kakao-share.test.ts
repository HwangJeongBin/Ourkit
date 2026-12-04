import { afterEach, describe, expect, it, vi } from "vitest";
import { kakaoShare, kakaoShareEnabled, resetKakaoForTest } from "./kakao-share";

function stubKakao(initialized = false) {
  let inited = initialized;
  const kakao = {
    init: vi.fn(() => {
      inited = true;
    }),
    isInitialized: () => inited,
    Share: { sendScrap: vi.fn() },
  };
  vi.stubGlobal("window", { Kakao: kakao });
  return kakao;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetKakaoForTest();
});

describe("카카오톡 공유", () => {
  it("JavaScript 키가 없으면 버튼을 숨기고 공유하지 않음", async () => {
    vi.stubEnv("VITE_KAKAO_JS_KEY", "");
    const kakao = stubKakao();
    expect(kakaoShareEnabled()).toBe(false);
    expect(await kakaoShare("https://x.test/l/a")).toBe(false);
    expect(kakao.Share.sendScrap).not.toHaveBeenCalled();
  });

  it("키가 있으면 한 번만 초기화하고 링크 주소로 스크랩 공유", async () => {
    vi.stubEnv("VITE_KAKAO_JS_KEY", "test-js-key");
    const kakao = stubKakao();
    expect(kakaoShareEnabled()).toBe(true);
    expect(await kakaoShare("https://x.test/l/a")).toBe(true);
    expect(await kakaoShare("https://x.test/i/b")).toBe(true);
    expect(kakao.init).toHaveBeenCalledTimes(1);
    expect(kakao.init).toHaveBeenCalledWith("test-js-key");
    expect(kakao.Share.sendScrap).toHaveBeenNthCalledWith(1, { requestUrl: "https://x.test/l/a" });
    expect(kakao.Share.sendScrap).toHaveBeenNthCalledWith(2, { requestUrl: "https://x.test/i/b" });
  });

  it("이미 초기화돼 있으면 다시 초기화하지 않음", async () => {
    vi.stubEnv("VITE_KAKAO_JS_KEY", "test-js-key");
    const kakao = stubKakao(true);
    expect(await kakaoShare("u")).toBe(true);
    expect(kakao.init).not.toHaveBeenCalled();
  });

  it("공유 창을 못 열면 false", async () => {
    vi.stubEnv("VITE_KAKAO_JS_KEY", "test-js-key");
    const kakao = stubKakao(true);
    kakao.Share.sendScrap.mockImplementation(() => {
      throw new Error("도메인 미등록");
    });
    expect(await kakaoShare("u")).toBe(false);
  });

  it("SDK 를 못 불러오면 false, 다음에 다시 시도", async () => {
    vi.stubEnv("VITE_KAKAO_JS_KEY", "test-js-key");
    const scripts: { onerror?: () => void; onload?: () => void }[] = [];
    vi.stubGlobal("window", {});
    vi.stubGlobal("document", {
      createElement: () => ({}),
      head: {
        appendChild: (s: { onerror?: () => void }) => {
          scripts.push(s);
          queueMicrotask(() => s.onerror?.());
        },
      },
    });
    expect(await kakaoShare("u")).toBe(false);
    expect(await kakaoShare("u")).toBe(false);
    expect(scripts).toHaveLength(2);
  });
});
