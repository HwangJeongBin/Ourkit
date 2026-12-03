import { DEFAULT_THEME } from "@ourkit/schema";
import { describe, expect, it } from "vitest";
import { newQuestionId, validateQnaDraft } from "./editor";

const draft = (questions: { id: string; text: string }[], title = "제목") => ({
  title,
  config: { intro: "", questions, theme: DEFAULT_THEME },
});

describe("qna 편집기", () => {
  it("새 질문 id 는 형식에 맞고 기존 id 와 겹치지 않음", () => {
    const taken = new Set(["q1"]);
    for (let i = 0; i < 50; i++) {
      const id = newQuestionId(taken);
      expect(id).toMatch(/^[a-z0-9]{8}$/);
      expect(taken.has(id)).toBe(false);
      taken.add(id);
    }
  });

  it("제목·질문이 비었거나 질문이 없으면 저장 전에 막음", () => {
    expect(validateQnaDraft(draft([{ id: "q1", text: "질문" }]))).toBeNull();
    expect(validateQnaDraft(draft([{ id: "q1", text: "질문" }], " "))).toBe("제목을 써 주세요.");
    expect(validateQnaDraft(draft([{ id: "q1", text: "  " }]))).toBe("비어 있는 질문이 있어요.");
    expect(validateQnaDraft(draft([]))).toBe("질문을 하나 이상 넣어 주세요.");
  });
});
