import { QnaConfig } from "@ourkit/schema";
import type { EngineUi } from "../types";
import { type QnaDraft, QnaEditor, validateQnaDraft } from "./editor";
import { QnaRunner } from "./runner";

export const qnaUi: EngineUi<QnaDraft> = {
  Runner: QnaRunner,
  Editor: QnaEditor,
  toDraft: (s) => ({
    title: s.title,
    config: QnaConfig.parse(s.config),
    privateConfig: null,
    seed: null,
  }),
  validate: validateQnaDraft,
  toBody: (d) => ({ config: d.config }),
  privacy: {
    group: "내 답은 이 앱을 만든 그룹과 나만 볼 수 있어요.",
    public: "내 답은 이 링크로 들어온 모두가 볼 수 있어요.",
  },
};
