import { describe, expect, it } from "vitest";
import { surpriseWaitText } from "./surprise";

describe("깜짝 선물 남은 시간", () => {
  const now = new Date("2026-12-03T00:00:00Z");
  it("하루가 넘으면 일, 하루 안이면 시간, 한 시간 안이거나 지났으면 곧", () => {
    expect(surpriseWaitText("2026-12-10T00:00:00Z", now)).toBe("7일 뒤 열려요");
    expect(surpriseWaitText("2026-12-04T12:00:00Z", now)).toBe("2일 뒤 열려요");
    expect(surpriseWaitText("2026-12-03T05:30:00Z", now)).toBe("6시간 뒤 열려요");
    expect(surpriseWaitText("2026-12-03T00:30:00Z", now)).toBe("곧 열려요");
    expect(surpriseWaitText("2026-12-02T00:00:00Z", now)).toBe("곧 열려요");
  });
});
