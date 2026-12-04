import { CHECKLIST_SEED_MAX, DEFAULT_THEME } from "@ourkit/schema";
import { describe, expect, it } from "vitest";
import { type ChecklistDraft, checklistSeed, validateChecklistDraft } from "./editor";

const draft = (texts: string[], title = "버킷리스트"): ChecklistDraft => ({
  title,
  config: { intro: "", theme: DEFAULT_THEME },
  privateConfig: null,
  seed: { items: texts.map((text) => ({ text })) },
});

describe("체크리스트 편집기", () => {
  it("처음 항목은 빈 칸을 빼고 다듬어 보냄", () => {
    expect(checklistSeed(draft([" 우유 ", "", "  ", "계란"]))).toEqual({
      items: [{ text: "우유" }, { text: "계란" }],
    });
    expect(checklistSeed(draft(["", " "]))).toBeUndefined();
  });

  it("제목이 없거나 처음 항목이 너무 많으면 막음", () => {
    expect(validateChecklistDraft(draft(["a"]))).toBeNull();
    expect(validateChecklistDraft(draft(["a"], " "))).toBe("제목을 써 주세요.");
    const many = Array.from({ length: CHECKLIST_SEED_MAX + 1 }, (_, i) => `${i}`);
    expect(validateChecklistDraft(draft(many))).toContain("까지");
  });
});
