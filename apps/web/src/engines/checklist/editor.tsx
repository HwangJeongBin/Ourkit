import {
  CHECKLIST_ITEM_MAX,
  CHECKLIST_SEED_MAX,
  type ChecklistConfig,
  ChecklistConfig as ChecklistConfigSchema,
} from "@ourkit/schema";
import { Trash } from "@phosphor-icons/react";
import { Input } from "../../ui/input";
import {
  AddRowButton,
  IconBtn,
  Note,
  SectionHead,
  TitleIntro,
  firstProblem,
} from "../editor-parts";
import { ThemePicker } from "../theme-picker";
import type { EditorProps, EngineDraft } from "../types";

export type ChecklistDraft = EngineDraft<ChecklistConfig, null>;

/** 편집 중인 처음 항목 문구(빈 줄 포함) */
export const seedTexts = (d: ChecklistDraft): string[] =>
  (d.seed?.items ?? []).map((x) => String(x.text ?? ""));

export function validateChecklistDraft(d: ChecklistDraft): string | null {
  const texts = seedTexts(d).filter((t) => t.trim());
  return firstProblem(
    d.title,
    [
      texts.length > CHECKLIST_SEED_MAX &&
        `처음 항목은 ${CHECKLIST_SEED_MAX}개까지 넣을 수 있어요.`,
    ],
    ChecklistConfigSchema.safeParse(d.config),
  );
}

/** 저장할 처음 항목: 빈 줄은 빼고 앞뒤 공백을 지웁니다. */
export function checklistSeed(d: ChecklistDraft) {
  const texts = seedTexts(d)
    .map((t) => t.trim())
    .filter(Boolean);
  return texts.length ? { items: texts.map((text) => ({ text })) } : undefined;
}

export function ChecklistEditor(props: EditorProps<ChecklistDraft>) {
  const { value } = props;
  const { config } = value;
  const set = (patch: Partial<ChecklistConfig>) =>
    props.onChange({ ...value, config: { ...config, ...patch } });
  const texts = seedTexts(value);
  const setTexts = (next: string[]) =>
    props.onChange({ ...value, seed: { items: next.map((text) => ({ text })) } });

  return (
    <div className="space-y-6">
      <TitleIntro
        title={value.title}
        intro={config.intro}
        onTitle={(title) => props.onChange({ ...value, title })}
        onIntro={(intro) => set({ intro })}
      />
      {props.mode === "create" ? (
        <section>
          <SectionHead title="처음 항목" count={texts.length} max={CHECKLIST_SEED_MAX} />
          <ol className="space-y-2">
            {texts.map((t, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 순서를 바꾸지 않는 단순 목록
              <li key={i} className="flex items-center gap-1.5" data-testid="seed-row">
                <Input
                  aria-label={`처음 항목 ${i + 1}`}
                  value={t}
                  maxLength={CHECKLIST_ITEM_MAX}
                  onChange={(e) => setTexts(texts.map((x, j) => (j === i ? e.target.value : x)))}
                />
                <IconBtn
                  label={`처음 항목 ${i + 1} 지우기`}
                  onClick={() => setTexts(texts.filter((_, j) => j !== i))}
                >
                  <Trash size={18} />
                </IconBtn>
              </li>
            ))}
          </ol>
          <AddRowButton
            disabled={texts.length >= CHECKLIST_SEED_MAX}
            onClick={() => setTexts([...texts, ""])}
          >
            항목 추가
          </AddRowButton>
          <p className="mt-2 text-xs text-muted">
            빈 칸은 저장하지 않아요. 만든 뒤에도 앱 화면에서 함께 추가할 수 있어요.
          </p>
        </section>
      ) : (
        <Note>항목은 앱 화면에서 바로 추가하고 고치고 지울 수 있어요.</Note>
      )}
      <ThemePicker value={config.theme} onChange={(theme) => set({ theme })} />
    </div>
  );
}
