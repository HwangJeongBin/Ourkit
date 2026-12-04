import { MessageConfig } from "@ourkit/schema";
import type { EngineUi } from "../types";
import { type MessageDraft, MessageEditor, validateMessageDraft } from "./editor";
import { MessageRunner } from "./runner";

export const messageUi: EngineUi<MessageDraft> = {
  Runner: MessageRunner,
  Editor: MessageEditor,
  toDraft: (s) => ({
    title: s.title,
    config: MessageConfig.parse(s.config),
    privateConfig: null,
    seed: null,
  }),
  validate: validateMessageDraft,
  toBody: (d) => ({ config: d.config }),
  privacy: {
    group: "내 메시지는 이 앱을 만든 그룹과 나만 볼 수 있어요.",
    public: "내 메시지는 이 링크로 들어온 모두가 볼 수 있어요.",
  },
};
