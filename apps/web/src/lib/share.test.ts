import { afterEach, describe, expect, it, vi } from "vitest";
import { canNativeShare, shareOrCopy } from "./share";

function stubNavigator(opts: { share?: () => Promise<void>; clipboardOk?: boolean }) {
  const writeText = vi.fn(async () => {
    if (!opts.clipboardOk) throw new Error("denied");
  });
  vi.stubGlobal("navigator", { share: opts.share, clipboard: { writeText } });
  return writeText;
}

afterEach(() => vi.unstubAllGlobals());

describe("shareOrCopy", () => {
  it("공유 시트를 열면 안내 없음, 복사하지 않음", async () => {
    const share = vi.fn(async () => {});
    const writeText = stubNavigator({ share, clipboardOk: true });
    expect(await shareOrCopy("https://x.test/l/a", "퀴즈")).toBeNull();
    expect(share).toHaveBeenCalledWith({ url: "https://x.test/l/a", title: "퀴즈" });
    expect(writeText).not.toHaveBeenCalled();
  });

  it("사용자가 공유 시트를 닫으면(AbortError) 복사하지 않음", async () => {
    const writeText = stubNavigator({
      share: async () => {
        throw new DOMException("cancel", "AbortError");
      },
      clipboardOk: true,
    });
    expect(await shareOrCopy("u", "t")).toBeNull();
    expect(writeText).not.toHaveBeenCalled();
  });

  it("공유 시트가 없는 브라우저(인앱 등)면 복사하고 그 이유를 알려 줌", async () => {
    const writeText = stubNavigator({ clipboardOk: true });
    expect(await shareOrCopy("u", "t")).toMatch(/공유 창을 열 수 없어 링크를 복사했어요/);
    expect(writeText).toHaveBeenCalledWith("u");
  });

  it("공유 시트가 막히면(NotAllowedError) 복사로 대신", async () => {
    stubNavigator({
      share: async () => {
        throw new DOMException("no gesture", "NotAllowedError");
      },
      clipboardOk: true,
    });
    expect(await shareOrCopy("u", "t")).toBe("링크를 복사했어요");
  });

  it("복사도 안 되면 직접 복사하라고 안내", async () => {
    stubNavigator({ clipboardOk: false });
    expect(await shareOrCopy("u", "t")).toMatch(/길게 눌러 복사/);
  });
});

describe("canNativeShare", () => {
  it("navigator.share 가 있을 때만 공유하기 버튼을 보임", () => {
    stubNavigator({ share: async () => {} });
    expect(canNativeShare()).toBe(true);
    stubNavigator({});
    expect(canNativeShare()).toBe(false);
  });
});
