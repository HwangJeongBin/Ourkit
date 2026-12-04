import { QNA_QUESTIONS_MAX, type QnaConfig, QnaConfig as QnaConfigSchema } from "@ourkit/schema";
import { ArrowDown, ArrowUp, Trash } from "@phosphor-icons/react";
import { Textarea } from "../../ui/input";
import {
  AddRowButton,
  IconBtn,
  SectionHead,
  TitleIntro,
  firstProblem,
  moveItem,
} from "../editor-parts";
import { ThemePicker } from "../theme-picker";
import type { EditorProps, EngineDraft } from "../types";

export type QnaDraft = EngineDraft<QnaConfig, null>;

/** 새 질문 id: 소문자·숫자 8자, 기존 id 와 겹치지 않게 */
export function newQuestionId(taken: ReadonlySet<string>): string {
  for (;;) {
    const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) =>
      "abcdefghijklmnopqrstuvwxyz0123456789".charAt(b % 36),
    ).join("");
    if (!taken.has(id)) return id;
  }
}

/** 저장 전 검사. 문제가 없으면 null */
export function validateQnaDraft(d: Pick<QnaDraft, "title" | "config">): string | null {
  return firstProblem(
    d.title,
    [d.config.questions.some((q) => !q.text.trim()) && "비어 있는 질문이 있어요."],
    QnaConfigSchema.safeParse(d.config),
  );
}

export function QnaEditor(props: EditorProps<QnaDraft>) {
  const { value } = props;
  const { config } = value;
  const set = (patch: Partial<QnaConfig>) =>
    props.onChange({ ...value, config: { ...config, ...patch } });
  const questions = config.questions;

  return (
    <div className="space-y-6">
      <TitleIntro
        title={value.title}
        intro={config.intro}
        onTitle={(title) => props.onChange({ ...value, title })}
        onIntro={(intro) => set({ intro })}
      />
      <section>
        <SectionHead title="질문" count={questions.length} max={QNA_QUESTIONS_MAX} />
        <ol className="space-y-2">
          {questions.map((q, i) => (
            <li key={q.id} className="flex items-start gap-1.5" data-testid="question-row">
              <span className="mt-3 w-6 shrink-0 text-center text-sm font-semibold text-muted">
                {i + 1}
              </span>
              <Textarea
                aria-label={`질문 ${i + 1}`}
                className="min-h-11 py-2.5"
                rows={1}
                autoGrow
                value={q.text}
                maxLength={200}
                onChange={(e) =>
                  set({
                    questions: questions.map((x) =>
                      x.id === q.id ? { ...x, text: e.target.value } : x,
                    ),
                  })
                }
              />
              <div className="flex shrink-0 flex-col">
                <IconBtn
                  label="위로"
                  disabled={i === 0}
                  onClick={() => set({ questions: moveItem(questions, i, -1) })}
                >
                  <ArrowUp size={16} />
                </IconBtn>
                <IconBtn
                  label="아래로"
                  disabled={i === questions.length - 1}
                  onClick={() => set({ questions: moveItem(questions, i, 1) })}
                >
                  <ArrowDown size={16} />
                </IconBtn>
              </div>
              <IconBtn
                label={`질문 ${i + 1} 지우기`}
                disabled={questions.length <= 1}
                onClick={() => set({ questions: questions.filter((x) => x.id !== q.id) })}
              >
                <Trash size={18} />
              </IconBtn>
            </li>
          ))}
        </ol>
        <AddRowButton
          disabled={questions.length >= QNA_QUESTIONS_MAX}
          onClick={() =>
            set({
              questions: [
                ...questions,
                { id: newQuestionId(new Set(questions.map((q) => q.id))), text: "" },
              ],
            })
          }
        >
          질문 추가
        </AddRowButton>
        <p className="mt-2 text-xs text-muted">
          이미 답이 있는 질문을 지우면 그 질문의 답도 더 이상 보이지 않아요.
        </p>
      </section>
      <ThemePicker value={config.theme} onChange={(theme) => set({ theme })} />
    </div>
  );
}
