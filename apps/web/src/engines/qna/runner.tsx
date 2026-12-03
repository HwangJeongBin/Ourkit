import { type AppRecord, QnaConfig } from "@ourkit/schema";
import { ChatCircleDots, Lock, PencilSimple, Trash } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { errorText } from "../../lib/errors";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Confirm } from "../../ui/confirm";
import { Textarea } from "../../ui/input";
import { ErrorNote, Loading } from "../../ui/page";
import type { RunnerProps } from "../types";
import { useCollection } from "../use-collection";

type Mode = { kind: "intro" } | { kind: "question"; index: number } | { kind: "results" };

const answerOf = (r: AppRecord) => ({
  questionId: String(r.data.questionId ?? ""),
  text: String(r.data.text ?? ""),
});

/** 질문·답변 엔진. 한 화면에 한 질문씩 답하고, 질문별로 모인 답을 봅니다. */
export function QnaRunner(props: RunnerProps) {
  const parsed = useMemo(() => QnaConfig.safeParse(props.config), [props.config]);
  const answers = useCollection(props.data, "answers");
  const [mode, setMode] = useState<Mode | null>(null);

  if (!parsed.success) return <ErrorNote>설정을 읽을 수 없어요.</ErrorNote>;
  const config = parsed.data;
  const { questions } = config;
  if (answers.records === null) {
    return answers.error ? <ErrorNote>{errorText(answers.error)}</ErrorNote> : <Loading />;
  }

  const mine = new Map<string, AppRecord>();
  for (const r of answers.records) if (r.mine) mine.set(answerOf(r).questionId, r);
  const answeredAll = questions.every((q) => mine.has(q.id));
  const current: Mode = mode ?? (answeredAll ? { kind: "results" } : { kind: "intro" });
  const firstUnanswered = Math.max(
    0,
    questions.findIndex((q) => !mine.has(q.id)),
  );

  if (current.kind === "intro") {
    return (
      <Intro
        title={props.title}
        emoji={config.theme.emoji}
        intro={config.intro}
        count={questions.length}
        onStart={() => setMode({ kind: "question", index: firstUnanswered })}
        onResults={
          // 볼 수 있는 답(내 답, 그룹 답)이 있거나 관리하는 사람이면 결과로 바로 갈 수 있음
          answers.records.length > 0 || props.viewer.canManage
            ? () => setMode({ kind: "results" })
            : undefined
        }
      />
    );
  }

  if (current.kind === "question") {
    const q = questions[current.index];
    if (!q) return null;
    const existing = mine.get(q.id);
    return (
      <QuestionStep
        key={q.id}
        index={current.index}
        total={questions.length}
        text={q.text}
        initial={existing ? answerOf(existing).text : ""}
        onBack={
          current.index > 0 ? () => setMode({ kind: "question", index: current.index - 1 }) : null
        }
        onSubmit={async (text) => {
          const trimmed = text.trim();
          if (existing && trimmed && trimmed !== answerOf(existing).text) {
            await answers.update(existing.id, { text: trimmed });
          } else if (!existing && trimmed) {
            await answers.add({ questionId: q.id, text: trimmed });
          }
          const next = current.index + 1;
          setMode(
            next < questions.length ? { kind: "question", index: next } : { kind: "results" },
          );
        }}
      />
    );
  }

  const hidden = props.viewer.kind === "participant" && props.viewer.visibility === "group";
  return (
    <div className="space-y-4">
      <div className="pt-2 text-center">
        <div className="text-4xl" aria-hidden>
          {config.theme.emoji}
        </div>
        <h1 className="mt-2 text-2xl">{props.title}</h1>
      </div>
      {hidden && (
        <p className="flex items-start gap-2 rounded-md bg-surface px-3 py-2.5 text-sm text-muted">
          <Lock size={18} className="mt-0.5 shrink-0" />
          '그룹에서만 보기'로 공유된 링크라서 다른 사람의 답은 보이지 않아요. 내 답만 보여요.
        </p>
      )}
      {answers.error != null && <ErrorNote>{errorText(answers.error)}</ErrorNote>}
      {questions.map((q, i) => {
        const list = answers.records?.filter((r) => answerOf(r).questionId === q.id) ?? [];
        return (
          <Card key={q.id} data-testid="qna-question">
            <p className="text-sm font-semibold text-accent">Q{i + 1}</p>
            <h2 className="mt-0.5 font-sans text-[17px] font-semibold leading-snug">{q.text}</h2>
            {list.length === 0 ? (
              <p className="mt-3 flex items-center gap-1.5 text-sm text-muted">
                <ChatCircleDots size={18} /> 아직 답이 없어요
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {list.map((r) => (
                  <AnswerItem
                    key={r.id}
                    record={r}
                    canDelete={r.mine || props.viewer.canManage}
                    onEdit={r.mine ? () => setMode({ kind: "question", index: i }) : undefined}
                    onDelete={() => answers.remove(r.id)}
                  />
                ))}
              </ul>
            )}
            {!mine.has(q.id) && (
              <Button
                variant="secondary"
                size="sm"
                className="mt-3"
                onClick={() => setMode({ kind: "question", index: i })}
              >
                <PencilSimple size={16} /> 답하기
              </Button>
            )}
          </Card>
        );
      })}
    </div>
  );
}

function Intro(props: {
  title: string;
  emoji: string;
  intro: string;
  count: number;
  onStart: () => void;
  onResults?: () => void;
}) {
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center text-center">
      <div className="text-6xl" aria-hidden>
        {props.emoji}
      </div>
      <h1 className="mt-4 text-3xl leading-tight">{props.title}</h1>
      {props.intro && (
        <p className="mt-3 whitespace-pre-line text-[15px] text-muted">{props.intro}</p>
      )}
      <p className="mt-2 text-sm text-muted">질문 {props.count}개</p>
      <div className="mt-8 w-full space-y-2">
        <Button size="lg" onClick={props.onStart}>
          답하러 가기
        </Button>
        {props.onResults && (
          <Button size="lg" variant="ghost" onClick={props.onResults}>
            모인 답 보기
          </Button>
        )}
      </div>
    </div>
  );
}

function QuestionStep(props: {
  index: number;
  total: number;
  text: string;
  initial: string;
  onBack: (() => void) | null;
  onSubmit: (text: string) => Promise<void>;
}) {
  const [text, setText] = useState(props.initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const last = props.index + 1 === props.total;

  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      await props.onSubmit(text);
    } catch (e) {
      setErr(errorText(e));
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-[60dvh] flex-col">
      <div className="h-1.5 overflow-hidden rounded-full bg-ink/10" aria-hidden>
        <div
          className="h-full rounded-full bg-accent transition-all"
          style={{ width: `${((props.index + 1) / props.total) * 100}%` }}
        />
      </div>
      <p className="mt-6 text-sm font-semibold text-accent">
        {props.index + 1} / {props.total}
      </p>
      <h2 className="mt-1 text-2xl leading-snug">{props.text}</h2>
      <Textarea
        aria-label="답"
        className="mt-5 min-h-36 text-base"
        value={text}
        maxLength={1000}
        placeholder="여기에 답을 써 주세요"
        onChange={(e) => setText(e.target.value)}
      />
      {err && <div className="mt-3">{<ErrorNote>{err}</ErrorNote>}</div>}
      <div className="mt-6 flex gap-2">
        {props.onBack && (
          <Button variant="secondary" onClick={props.onBack} disabled={busy}>
            이전
          </Button>
        )}
        <Button className="flex-1" onClick={submit} disabled={busy}>
          {text.trim() ? (last ? "다 했어요" : "다음") : last ? "건너뛰고 마치기" : "건너뛰기"}
        </Button>
      </div>
    </div>
  );
}

function AnswerItem(props: {
  record: AppRecord;
  canDelete: boolean;
  onEdit?: () => void;
  onDelete: () => Promise<void>;
}) {
  const { record: r } = props;
  const [err, setErr] = useState<string | null>(null);
  return (
    <li className="rounded-md bg-bg px-3 py-2.5" data-testid="qna-answer">
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold">
          {r.author.name}
          {r.author.left && <span className="font-normal text-muted"> (나간 멤버)</span>}
        </span>
        {r.mine && (
          <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold text-accent">
            나
          </span>
        )}
        <span className="flex-1" />
        {props.onEdit && (
          <Button variant="ghost" size="icon" aria-label="답 고치기" onClick={props.onEdit}>
            <PencilSimple size={18} />
          </Button>
        )}
        {props.canDelete && (
          <Confirm
            trigger={
              <Button variant="ghost" size="icon" aria-label="답 지우기">
                <Trash size={18} />
              </Button>
            }
            title="이 답을 지울까요?"
            description="지운 답은 되돌릴 수 없어요."
            confirmLabel="지우기"
            danger
            onConfirm={() => {
              props.onDelete().catch((e) => setErr(errorText(e)));
            }}
          />
        )}
      </div>
      <p className="mt-1 whitespace-pre-line break-words text-[15px]">
        {String(r.data.text ?? "")}
      </p>
      {err && <ErrorNote>{err}</ErrorNote>}
    </li>
  );
}
