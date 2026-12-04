import type { AppRecord } from "@ourkit/schema";
import { describe, expect, it } from "vitest";
import { splitItems } from "./logic";

const r = (id: string, done: boolean, checkedAt: string | null = null) =>
  ({
    id,
    data: { text: id, done, checkedBy: done ? "나" : null, checkedAt },
  }) as unknown as AppRecord;

describe("체크리스트 정렬", () => {
  it("안 한 항목은 추가한 순서로 위에, 한 항목은 체크한 순서로 아래에", () => {
    const { open, done } = splitItems([
      r("a", true, "2026-12-04T10:00:00Z"),
      r("b", false),
      r("c", true, "2026-12-04T09:00:00Z"),
      r("d", false),
    ]);
    expect(open.map((x) => x.id)).toEqual(["b", "d"]);
    expect(done.map((x) => x.id)).toEqual(["c", "a"]);
  });
});
