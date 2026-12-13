import { describe, expect, it } from "vitest";
import { ageGroupOf, ageOn, parseBirthDate } from "./age";

// 2026-12-14 00:30 KST = 2026-12-13 15:30 UTC
const NOW = new Date("2026-12-13T15:30:00Z");

describe("나이 계산", () => {
  it("한국 시간 날짜로 만 나이를 셉니다", () => {
    expect(ageOn("2012-12-14", NOW)).toBe(14); // 오늘(KST) 생일
    expect(ageOn("2012-12-15", NOW)).toBe(13);
    expect(ageOn("2008-12-14", NOW)).toBe(18);
    expect(ageOn("2008-12-15", NOW)).toBe(17);
  });
  it("2월 29일생은 평년에 3월 1일에 한 살 먹습니다", () => {
    expect(ageOn("2008-02-29", new Date("2026-02-28T03:00:00Z"))).toBe(17);
    expect(ageOn("2008-02-29", new Date("2026-03-01T03:00:00Z"))).toBe(18);
  });
  it("없는 날짜는 거릅니다", () => {
    expect(parseBirthDate("2010-02-30")).toBeNull();
    expect(parseBirthDate("2010-13-01")).toBeNull();
    expect(parseBirthDate("20100101")).toBeNull();
    expect(ageOn("2010-02-30", NOW)).toBeNull();
  });
  it("나이 구간", () => {
    expect(ageGroupOf(null, NOW)).toBe("unknown");
    expect(ageGroupOf("2008-12-15", NOW)).toBe("teen");
    expect(ageGroupOf("2008-12-14", NOW)).toBe("adult");
  });
});
