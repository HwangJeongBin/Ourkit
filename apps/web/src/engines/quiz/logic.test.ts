import type { AppRecord } from "@ourkit/schema";
import { describe, expect, it } from "vitest";
import {
  addQuestion,
  moveQuestion,
  rankSubmissions,
  removeChoice,
  removeQuestion,
  submissionOf,
} from "./logic";

const rec = (id: string, score: number, t: number, extra: Partial<AppRecord> = {}): AppRecord => ({
  id,
  collection: "submissions",
  data: { score, total: 5 },
  author: { kind: "member", userId: null, name: id, left: false },
  mine: false,
  createdAt: new Date(t).toISOString(),
  updatedAt: new Date(t).toISOString(),
  deleted: false,
  reveal: null,
  ...extra,
});

const edit = () => ({
  questions: [
    { text: "a", choices: ["0", "1", "2"] },
    { text: "b", choices: ["0", "1"] },
  ],
  answers: [2, 1],
});

describe("퀴즈 순위", () => {
  it("점수 내림차순, 같은 점수는 먼저 낸 순서·같은 순위", () => {
    const r = rankSubmissions([rec("a", 3, 1), rec("b", 5, 2), rec("c", 3, 0), rec("d", 1, 3)]);
    expect(r.map((x) => [x.record.id, x.rank])).toEqual([
      ["b", 1],
      ["c", 2],
      ["a", 2],
      ["d", 4],
    ]);
  });

  it("남의 제출은 점수만, 내 제출은 고른 답과 정답까지 읽음", () => {
    expect(submissionOf(rec("a", 3, 0))).toMatchObject({ score: 3, choices: null, answers: null });
    const mine = rec("m", 1, 0, {
      mine: true,
      data: { score: 1, total: 2, choices: [0, 1], correct: [true, false] },
      reveal: { answers: [0, 0] },
    });
    expect(submissionOf(mine)).toMatchObject({ choices: [0, 1], answers: [0, 0] });
  });
});

describe("퀴즈 편집", () => {
  it("선택지를 지우면 정답 번호를 맞춤", () => {
    expect(removeChoice(edit(), 0, 0).answers).toEqual([1, 1]); // 정답 뒤쪽 → 당김
    expect(removeChoice(edit(), 0, 2).answers).toEqual([0, 1]); // 정답을 지움 → 첫 선택지
    expect(removeChoice(edit(), 1, 0).answers).toEqual([2, 0]);
    expect(removeChoice(edit(), 0, 0).questions[0]?.choices).toEqual(["1", "2"]);
  });

  it("문제를 옮기거나 지우면 정답도 함께", () => {
    expect(moveQuestion(edit(), 0, 1)).toMatchObject({
      questions: [{ text: "b" }, { text: "a" }],
      answers: [1, 2],
    });
    expect(removeQuestion(edit(), 0)).toMatchObject({ questions: [{ text: "b" }], answers: [1] });
    expect(addQuestion(edit()).answers).toEqual([2, 1, 0]);
  });
});
