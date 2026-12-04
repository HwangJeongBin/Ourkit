import { describe, expect, it } from "vitest";
import { readRunMessage } from "./messages";

const frame = {} as Window;
const other = {} as Window;
const ev = (data: unknown, origin = "null", source: unknown = frame) =>
  ({ data, origin, source }) as Pick<MessageEvent, "data" | "origin" | "source">;

describe("실행 칸 메시지 검사", () => {
  it("우리 iframe 의 격리 칸(출처 null)이 보낸 것만 받음", () => {
    expect(readRunMessage(ev({ __ourkit: 1, type: "loaded" }), frame)).toEqual({ type: "loaded" });
    // 다른 창(다른 탭, 다른 iframe)이 보낸 것
    expect(readRunMessage(ev({ __ourkit: 1, type: "loaded" }, "null", other), frame)).toBeNull();
    // 출처가 있는 페이지(격리가 풀린 경우 포함)가 보낸 것
    expect(
      readRunMessage(ev({ __ourkit: 1, type: "expired" }, "https://ourkit.test"), frame),
    ).toBeNull();
    // iframe 이 아직 없을 때
    expect(readRunMessage(ev({ __ourkit: 1, type: "loaded" }), null)).toBeNull();
  });

  it("모양이 어긋난 메시지는 버리고, 오류 내용은 길이를 자름", () => {
    for (const data of [null, "loaded", { type: "loaded" }, { __ourkit: 1, type: "navigate" }]) {
      expect(readRunMessage(ev(data), frame)).toBeNull();
    }
    const m = readRunMessage(
      ev({ __ourkit: 1, type: "error", kind: "evil", message: "x".repeat(5000), where: 3 }),
      frame,
    );
    expect(m).toEqual({ type: "error", kind: "error", message: "x".repeat(1000), where: "" });
  });
});

describe("연결 다리 호출 메시지", () => {
  it("번호·함수 이름·인자 배열이 맞을 때만 받음", () => {
    expect(
      readRunMessage(ev({ __ourkit: 1, type: "call", id: 3, method: "members", args: [] }), frame),
    ).toEqual({ type: "call", id: 3, method: "members", args: [] });
    for (const bad of [
      { id: "3", method: "members", args: [] },
      { id: 1.5, method: "members", args: [] },
      { id: 1, method: 7, args: [] },
      { id: 1, method: "m".repeat(41), args: [] },
      { id: 1, method: "members", args: {} },
    ]) {
      expect(readRunMessage(ev({ __ourkit: 1, type: "call", ...bad }), frame)).toBeNull();
    }
    // 다른 창이 흉내 낸 호출
    expect(
      readRunMessage(
        ev({ __ourkit: 1, type: "call", id: 1, method: "members", args: [] }, "null", other),
        frame,
      ),
    ).toBeNull();
  });
});
