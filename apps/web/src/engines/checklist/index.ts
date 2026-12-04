import { ChecklistConfig } from "@ourkit/schema";
import type { EngineUi } from "../types";
import {
  type ChecklistDraft,
  ChecklistEditor,
  checklistSeed,
  validateChecklistDraft,
} from "./editor";
import { ChecklistRunner } from "./runner";

export const checklistUi: EngineUi<ChecklistDraft> = {
  Runner: ChecklistRunner,
  Editor: ChecklistEditor,
  toDraft: (s) => ({
    title: s.title,
    config: ChecklistConfig.parse(s.config),
    privateConfig: null,
    seed: s.seed?.items ? { items: s.seed.items } : null,
  }),
  validate: validateChecklistDraft,
  toBody: (d, mode) => {
    const seed = mode === "create" ? checklistSeed(d) : undefined;
    return { config: d.config, ...(seed && { seed }) };
  },
  preview: (d) => ({
    seed: checklistSeed(d) ?? null,
    hooks: {
      items: {
        add: (input) => ({ data: { ...input, done: false, checkedBy: null, checkedAt: null } }),
        patch: (cur, input) => {
          const next = { ...cur, ...input };
          if (input.done !== undefined && input.done !== cur.done) {
            next.checkedBy = input.done ? "나 (미리보기)" : null;
            next.checkedAt = input.done ? new Date().toISOString() : null;
          }
          return next;
        },
      },
    },
  }),
  // 체크리스트는 공개 범위와 상관없이 링크로 들어온 모두가 항목을 봅니다.
  privacy: null,
};
