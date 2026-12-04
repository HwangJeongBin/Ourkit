import { describe, expect, it } from "vitest";
import { createMemoryDataApi } from "./memory-data";

describe("createMemoryDataApi", () => {
  it("추가·수정·삭제와 커서 이어 받기가 서버와 같은 모양", async () => {
    const d = createMemoryDataApi();
    const col = d.collection("answers");
    const a = await col.add({ questionId: "q1", text: "가" });
    const b = await col.add({ questionId: "q2", text: "나" });
    const first = await col.list();
    expect(first.records.map((r) => r.id)).toEqual([a.id, b.id]);

    await col.update(a.id, { text: "가2" });
    await col.remove(b.id);
    const next = await col.list({ after: first.cursor });
    expect(next.records).toHaveLength(2);
    expect(next.records.find((r) => r.id === a.id)?.data).toEqual({
      questionId: "q1",
      text: "가2",
    });
    expect(next.records.find((r) => r.id === b.id)?.deleted).toBe(true);

    const again = await col.list({ after: next.cursor });
    expect(again.records).toEqual([]);
    expect(again.cursor).toBe(next.cursor);
    // 처음부터 받으면 지운 기록은 안 보임
    expect((await col.list()).records.map((r) => r.id)).toEqual([a.id]);
  });

  it("다른 컬렉션과 섞이지 않고 storage 도 동작", async () => {
    const d = createMemoryDataApi();
    await d.collection("a").add({ x: 1 });
    expect((await d.collection("b").list()).records).toEqual([]);
    await d.storage.set("k", { v: 1 });
    expect((await d.storage.get("k")).value).toEqual({ v: 1 });
    expect((await d.storage.get("k", "me")).value).toBeNull();
  });

  it("처음 기록과 엔진 처리(추가·수정)를 거침", async () => {
    const d = createMemoryDataApi({
      authorName: "나",
      seed: { items: [{ text: "우유" }, { text: "계란" }] },
      hooks: {
        items: {
          add: (input) => ({ data: { ...input, done: false }, reveal: { n: 1 } }),
          patch: (cur, input) => ({ ...cur, ...input, by: "나" }),
        },
      },
    });
    const col = d.collection("items");
    const { records } = await col.list();
    expect(records.map((r) => r.data)).toEqual([
      { text: "우유", done: false },
      { text: "계란", done: false },
    ]);
    expect(records[0]?.reveal).toEqual({ n: 1 });
    expect(String(records[0]?.createdAt) < String(records[1]?.createdAt)).toBe(true);
    const r = await col.update(String(records[0]?.id), { done: true });
    expect(r.data).toEqual({ text: "우유", done: true, by: "나" });
  });
});
