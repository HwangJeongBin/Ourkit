import type { AppRecord } from "@ourkit/schema";
import { describe, expect, it } from "vitest";
import { messageOf, newestFirst } from "./logic";

const rec = (id: string, t: number, data: Record<string, unknown>): AppRecord => ({
  id,
  collection: "messages",
  data,
  author: { kind: "member", userId: null, name: id, left: false },
  mine: false,
  createdAt: new Date(t).toISOString(),
  updatedAt: new Date(t).toISOString(),
  deleted: false,
  reveal: null,
});

describe("메시지", () => {
  it("색이 없거나 모르는 값이면 노랑", () => {
    expect(messageOf(rec("a", 0, { text: "hi" }))).toEqual({ text: "hi", style: "yellow" });
    expect(messageOf(rec("a", 0, { text: "hi", style: "nope" })).style).toBe("yellow");
    expect(messageOf(rec("a", 0, { text: "hi", style: "pink" })).style).toBe("pink");
  });

  it("새 메시지가 위로", () => {
    const r = newestFirst([rec("a", 1, {}), rec("b", 3, {}), rec("c", 2, {})]);
    expect(r.map((x) => x.id)).toEqual(["b", "c", "a"]);
  });
});
