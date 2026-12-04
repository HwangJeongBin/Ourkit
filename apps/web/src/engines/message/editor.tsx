import { type MessageConfig, MessageConfig as MessageConfigSchema } from "@ourkit/schema";
import { Note, TitleIntro, firstProblem } from "../editor-parts";
import { ThemePicker } from "../theme-picker";
import type { EditorProps, EngineDraft } from "../types";

export type MessageDraft = EngineDraft<MessageConfig, null>;

export const validateMessageDraft = (d: MessageDraft) =>
  firstProblem(d.title, [], MessageConfigSchema.safeParse(d.config));

export function MessageEditor(props: EditorProps<MessageDraft>) {
  const { value } = props;
  const { config } = value;
  const set = (patch: Partial<MessageConfig>) =>
    props.onChange({ ...value, config: { ...config, ...patch } });
  return (
    <div className="space-y-6">
      <TitleIntro
        title={value.title}
        intro={config.intro}
        onTitle={(title) => props.onChange({ ...value, title })}
        onIntro={(intro) => set({ intro })}
      />
      <Note>메시지는 앱 화면에서 남겨요. 미리보기에서 카드 모양을 확인해 보세요.</Note>
      <ThemePicker value={config.theme} onChange={(theme) => set({ theme })} />
    </div>
  );
}
