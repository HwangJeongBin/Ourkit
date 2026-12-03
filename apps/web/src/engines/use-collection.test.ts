import type { AppRecord } from "@ourkit/schema";
import { describe, expect, it } from "vitest";
import { mergeRecords } from "./use-collection";

const rec = (id: string, createdAt: string, extra: Partial<AppRecord> = {}): AppRecord => ({
  id,
  collection: "answers",
  data: {},
  author: { kind: "member", userId: null, name: "a", left: false },
  mine: false,
  createdAt,
  updatedAt: createdAt,
  deleted: false,
  reveal: null,
  ...extra,
});

describe("mergeRecords", () => {
  it("새 기록은 넣고, 바뀐 기록은 바꾸고, 삭제 표시는 빼며 만든 순서로 정렬", () => {
    const m = new Map<string, AppRecord>();
    mergeRecords(m, [rec("b", "2026-01-02"), rec("a", "2026-01-01")]);
    const out = mergeRecords(m, [
      rec("a", "2026-01-01", { data: { text: "바뀜" } }),
      rec("b", "2026-01-02", { deleted: true }),
      rec("c", "2026-01-03"),
    ]);
    expect(out.map((r) => r.id)).toEqual(["a", "c"]);
    expect(out[0]?.data).toEqual({ text: "바뀜" });
  });
});
