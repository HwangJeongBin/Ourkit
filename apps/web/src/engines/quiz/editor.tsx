import {
  QUIZ_CHOICES_MAX,
  QUIZ_CHOICES_MIN,
  QUIZ_QUESTIONS_MAX,
  type QuizConfig,
  QuizConfig as QuizConfigSchema,
  type QuizPrivateConfig,
} from "@ourkit/schema";
import { ArrowDown, ArrowUp, Plus, Trash } from "@phosphor-icons/react";
import { cn } from "../../lib/cn";
import { Input, Textarea } from "../../ui/input";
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
import {
  type QuizEdit,
  addChoice,
  addQuestion,
  moveQuestion,
  removeChoice,
  removeQuestion,
  setAnswer,
  setQuestion,
} from "./logic";

export type QuizDraft = EngineDraft<QuizConfig, QuizPrivateConfig>;

export function validateQuizDraft(d: QuizDraft): string | null {
  const qs = d.config.questions;
  return firstProblem(
    d.title,
    [
      qs.some((q) => !q.text.trim()) && "비어 있는 문제가 있어요.",
      qs.some((q) => q.choices.some((c) => !c.trim())) && "비어 있는 선택지가 있어요.",
      (d.privateConfig.answers.length !== qs.length ||
        d.privateConfig.answers.some((a, i) => a >= (qs[i]?.choices.length ?? 0))) &&
        "정답을 다시 골라 주세요.",
    ],
    QuizConfigSchema.safeParse(d.config),
  );
}

export function QuizEditor(props: EditorProps<QuizDraft>) {
  const { value } = props;
  const { config } = value;
  const set = (patch: Partial<QuizConfig>) =>
    props.onChange({ ...value, config: { ...config, ...patch } });
  const edit: QuizEdit = { questions: config.questions, answers: value.privateConfig.answers };
  const apply = (next: QuizEdit) =>
    props.onChange({
      ...value,
      config: { ...config, questions: next.questions },
      privateConfig: { answers: next.answers },
    });
  const qs = config.questions;

  return (
    <div className="space-y-6">
      <TitleIntro
        title={value.title}
        intro={config.intro}
        onTitle={(title) => props.onChange({ ...value, title })}
        onIntro={(intro) => set({ intro })}
      />
      <section className="space-y-3">
        <SectionHead title="문제" count={qs.length} max={QUIZ_QUESTIONS_MAX} />
        {props.mode === "create" ? (
          <Note>정답은 예시로 첫 번째 선택지가 골라져 있어요. 나에게 맞게 바꿔 주세요.</Note>
        ) : (
          <Note>문제나 정답을 바꿔도 이미 제출된 점수는 다시 채점되지 않아요.</Note>
        )}
        <ol className="space-y-3">
          {qs.map((q, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 문제에 id 가 없어 순서로 구분
            <li key={i} className="rounded-md border border-line p-3" data-testid="quiz-question">
              <div className="flex items-start gap-1.5">
                <span className="mt-3 w-6 shrink-0 text-center text-sm font-semibold text-muted">
                  {i + 1}
                </span>
                <Textarea
                  aria-label={`문제 ${i + 1}`}
                  className="min-h-11 py-2.5"
                  rows={1}
                  autoGrow
                  value={q.text}
                  maxLength={200}
                  onChange={(e) => apply(setQuestion(edit, i, { ...q, text: e.target.value }))}
                />
                <div className="flex shrink-0 flex-col">
                  <IconBtn
                    label="위로"
                    disabled={i === 0}
                    onClick={() => apply(moveQuestion(edit, i, -1))}
                  >
                    <ArrowUp size={16} />
                  </IconBtn>
                  <IconBtn
                    label="아래로"
                    disabled={i === qs.length - 1}
                    onClick={() => apply(moveQuestion(edit, i, 1))}
                  >
                    <ArrowDown size={16} />
                  </IconBtn>
                </div>
                <IconBtn
                  label={`문제 ${i + 1} 지우기`}
                  disabled={qs.length <= 1}
                  onClick={() => apply(removeQuestion(edit, i))}
                >
                  <Trash size={18} />
                </IconBtn>
              </div>
              <fieldset className="mt-2 space-y-1.5 pl-7">
                <legend className="sr-only">{`문제 ${i + 1} 선택지와 정답`}</legend>
                {q.choices.map((c, k) => {
                  const correct = edit.answers[i] === k;
                  return (
                    // biome-ignore lint/suspicious/noArrayIndexKey: 선택지는 순서로 구분
                    <div key={k} className="flex items-center gap-1.5">
                      <label
                        className={cn(
                          "flex h-11 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-semibold",
                          correct ? "bg-accent/15 text-accent" : "text-muted",
                        )}
                      >
                        <input
                          type="radio"
                          name={`answer-${i}`}
                          className="h-4 w-4 accent-accent"
                          aria-label={`문제 ${i + 1} 정답: ${k + 1}번`}
                          checked={correct}
                          onChange={() => apply(setAnswer(edit, i, k))}
                        />
                        정답
                      </label>
                      <Input
                        aria-label={`문제 ${i + 1} 선택지 ${k + 1}`}
                        value={c}
                        maxLength={100}
                        onChange={(e) =>
                          apply(
                            setQuestion(edit, i, {
                              ...q,
                              choices: q.choices.map((x, j) => (j === k ? e.target.value : x)),
                            }),
                          )
                        }
                      />
                      <IconBtn
                        label={`문제 ${i + 1} 선택지 ${k + 1} 지우기`}
                        disabled={q.choices.length <= QUIZ_CHOICES_MIN}
                        onClick={() => apply(removeChoice(edit, i, k))}
                      >
                        <Trash size={18} />
                      </IconBtn>
                    </div>
                  );
                })}
                {q.choices.length < QUIZ_CHOICES_MAX && (
                  <button
                    type="button"
                    onClick={() => apply(addChoice(edit, i))}
                    className="flex h-10 items-center gap-1 rounded px-2 text-sm font-semibold text-muted hover:bg-ink/5"
                  >
                    <Plus size={16} /> 선택지 추가
                  </button>
                )}
              </fieldset>
            </li>
          ))}
        </ol>
        <AddRowButton
          disabled={qs.length >= QUIZ_QUESTIONS_MAX}
          onClick={() => apply(addQuestion(edit))}
        >
          문제 추가
        </AddRowButton>
      </section>
      <ThemePicker value={config.theme} onChange={(theme) => set({ theme })} />
    </div>
  );
}
