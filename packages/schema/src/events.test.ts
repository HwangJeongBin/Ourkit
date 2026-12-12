import { describe, expect, it } from "vitest";
import { TrackedEvent, errorSig, sizeBucket } from "./events";

describe("사용 기록 목록", () => {
  it("정해 둔 이름·속성만 받음", () => {
    expect(TrackedEvent.safeParse({ name: "make_step", props: { step: 2 } }).success).toBe(true);
    expect(TrackedEvent.safeParse({ name: "make_step", props: { step: 9 } }).success).toBe(false);
    expect(TrackedEvent.safeParse({ name: "unknown", props: {} }).success).toBe(false);
    // 목록에 없는 속성(예: 글 내용)이 붙으면 거절
    expect(
      TrackedEvent.safeParse({ name: "make_step", props: { step: 2, idea: "비밀 글" } }).success,
    ).toBe(false);
    // 코드 자리에 긴 글·한글을 넣으면 거절
    expect(
      TrackedEvent.safeParse({ name: "screen_view", props: { screen: "우리 둘만의 비밀" } })
        .success,
    ).toBe(false);
  });

  it("오류 서명은 따옴표 안 글자·숫자·주소를 지움", () => {
    expect(errorSig("Cannot read properties of undefined (reading 'kimchi')")).toBe(
      "Cannot read properties of undefined (reading '…')",
    );
    expect(errorSig('Unexpected token "철수" at line 12:4')).toBe(
      'Unexpected token "…" at line #:#',
    );
    expect(errorSig("Failed to load https://example.com/a?b=1")).toBe("Failed to load <url>");
    expect(errorSig("x".repeat(200))).toHaveLength(80);
    // 두 번 거쳐도 같음(서버에서 한 번 더 거침)
    const once = errorSig("Bad 'a' 12");
    expect(errorSig(once)).toBe(once);
  });

  it("크기는 구간으로만", () => {
    expect([0, 1, 49, 50, 999, 1000, 150_000].map(sizeBucket)).toEqual([
      "0",
      "1-49",
      "1-49",
      "50-199",
      "200-999",
      "1k-9k",
      "100k+",
    ]);
  });
});
