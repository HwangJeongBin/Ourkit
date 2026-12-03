import {
  APP_TITLE_MAX,
  QNA_QUESTIONS_MAX,
  type QnaConfig,
  QnaConfig as QnaConfigSchema,
} from "@ourkit/schema";
import { ArrowDown, ArrowUp, Plus, Trash } from "@phosphor-icons/react";
import { Input, Label, Textarea } from "../../ui/input";
import { ThemePicker } from "../theme-picker";

export interface QnaDraft {
  title: string;
  config: QnaConfig;
}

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
export function validateQnaDraft(d: QnaDraft): string | null {
  if (!d.title.trim()) return "제목을 써 주세요.";
  if (d.config.questions.some((q) => !q.text.trim())) return "비어 있는 질문이 있어요.";
  const r = QnaConfigSchema.safeParse(d.config);
  return r.success ? null : (r.error.issues[0]?.message ?? "설정을 확인해 주세요.");
}

export function QnaEditor(props: { value: QnaDraft; onChange: (v: QnaDraft) => void }) {
  const { title, config } = props.value;
  const set = (patch: Partial<QnaConfig>) =>
    props.onChange({ title, config: { ...config, ...patch } });
  const questions = config.questions;
  const move = (i: number, d: -1 | 1) => {
    const next = [...questions];
    const [q] = next.splice(i, 1);
    if (q) next.splice(i + d, 0, q);
    set({ questions: next });
  };

  return (
    <div className="space-y-6">
      <section>
        <Label htmlFor="title">제목</Label>
        <Input
          id="title"
          value={title}
          maxLength={APP_TITLE_MAX}
          onChange={(e) => props.onChange({ title: e.target.value, config })}
        />
      </section>
      <section>
        <Label htmlFor="intro">안내 문구</Label>
        <Textarea
          id="intro"
          value={config.intro}
          maxLength={300}
          placeholder="참여하는 사람에게 보여 줄 한두 줄"
          onChange={(e) => set({ intro: e.target.value })}
        />
      </section>
      <section>
        <div className="mb-1.5 flex items-baseline justify-between">
          <span className="text-sm font-semibold">질문</span>
          <span className="text-xs text-muted">
            {questions.length} / {QNA_QUESTIONS_MAX}
          </span>
        </div>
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
                <IconBtn label="위로" disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp size={16} />
                </IconBtn>
                <IconBtn
                  label="아래로"
                  disabled={i === questions.length - 1}
                  onClick={() => move(i, 1)}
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
        <button
          type="button"
          disabled={questions.length >= QNA_QUESTIONS_MAX}
          onClick={() =>
            set({
              questions: [
                ...questions,
                { id: newQuestionId(new Set(questions.map((q) => q.id))), text: "" },
              ],
            })
          }
          className="mt-2 flex h-11 w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-line text-[15px] font-semibold text-muted hover:bg-surface disabled:opacity-50"
        >
          <Plus size={18} /> 질문 추가
        </button>
        <p className="mt-2 text-xs text-muted">
          이미 답이 있는 질문을 지우면 그 질문의 답도 더 이상 보이지 않아요.
        </p>
      </section>
      <ThemePicker value={config.theme} onChange={(theme) => set({ theme })} />
    </div>
  );
}

function IconBtn(props: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={props.label}
      disabled={props.disabled}
      onClick={props.onClick}
      className="inline-flex h-[22px] w-9 items-center justify-center rounded text-muted hover:bg-ink/5 disabled:opacity-30 [&:only-child]:h-11"
    >
      {props.children}
    </button>
  );
}
