import { OurkitApiError } from "@ourkit/client";
import { describe, expect, it } from "vitest";
import { createPreviewApi } from "./preview-data";

const secrets = {
  answers: { q1: ["사과", "Apple"] },
  locked: {
    dated: { content: "편지", openAt: "2027-05-01" },
    quiz: { content: "보물", or: "q1" },
    never: { content: "닫힘" },
  },
};

describe("createPreviewApi", () => {
  it("정답은 띄어쓰기·대소문자를 무시하고, 없는 키·물려받은 키는 틀림", async () => {
    const { html } = createPreviewApi({ me: "민지", secrets });
    expect(await html.secret("q1").check(" apple ")).toEqual({ correct: true });
    expect(await html.secret("q1").check("배")).toEqual({ correct: false });
    expect(await html.secret("toString").check("x")).toEqual({ correct: false });
    expect(await html.secret("nope").check("사과")).toEqual({ correct: false });
  });

  it("잠긴 내용: 서버와 같은 규칙(날짜·정답, 조건 없음은 닫힘, 없는 키 404)", async () => {
    let t = new Date("2026-12-06T00:00:00Z");
    const { html } = createPreviewApi({ me: "민지", secrets, now: () => t });
    expect(await html.locked("dated").open()).toMatchObject({ open: false, needs: null });
    t = new Date("2027-05-02T00:00:00Z");
    expect(await html.locked("dated").open()).toEqual({ open: true, content: "편지" });
    expect(await html.locked("quiz").open()).toMatchObject({ open: false, needs: "q1" });
    await html.secret("q1").check("사과");
    expect(await html.locked("quiz").open()).toEqual({ open: true, content: "보물" });
    expect(await html.locked("never").open()).toMatchObject({ open: false });
    await expect(html.locked("nope").open()).rejects.toBeInstanceOf(OurkitApiError);
    await expect(html.locked("constructor").open()).rejects.toMatchObject({ status: 404 });
  });

  it("비밀이 없어도 동작하고, 멤버는 나 혼자", async () => {
    const { html } = createPreviewApi({ me: "민지", secrets: null });
    expect(await html.members()).toEqual({ members: [{ name: "민지", isMe: true }] });
    expect(await html.secret("q1").check("사과")).toEqual({ correct: false });
  });

  it("점수는 최고 기록만, 뽑기는 다시 뽑기 전까지 고정", async () => {
    const { html } = createPreviewApi({ me: "민지", secrets: null });
    await html.scores("s").submit({ score: 10 });
    expect(await html.scores("s").submit({ score: 5 })).toEqual({ best: 10, improved: false });
    expect((await html.scores("s").top({})).scores).toEqual([
      { rank: 1, name: "민지", score: 10, isMe: true },
    ]);
    const a = await html.draws("d").pick({ candidates: ["a", "b", "c"], count: 2 });
    expect(a.result).toHaveLength(2);
    expect(await html.draws("d").pick({ candidates: ["x"], count: 1 })).toEqual(a);
    await html.draws("d").reset();
    expect(await html.draws("d").pick({ candidates: ["x"], count: 1 })).toEqual({ result: ["x"] });
    expect(await html.draws("d").manitto()).toEqual({ giveTo: null });
  });
});
