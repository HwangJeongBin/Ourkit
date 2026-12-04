import { type AppRecord, QuizConfig } from "@ourkit/schema";
import { Check, Lock, Trash, Trophy, X } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { cn } from "../../lib/cn";
import { errorText } from "../../lib/errors";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Confirm } from "../../ui/confirm";
import { ErrorNote, Loading } from "../../ui/page";
import { accessFor } from "../access";
import type { RunnerProps } from "../types";
import { useCollection } from "../use-collection";
import { rankSubmissions, submissionOf } from "./logic";

type Mode = { kind: "intro" } | { kind: "question"; index: number } | { kind: "ranking" };
type Access = ReturnType<typeof accessFor>;
type Question = QuizConfig["questions"][number];

/** 퀴즈 엔진. 한 문제씩 고르고 제출하면 서버가 채점합니다. 제출한 뒤에 정답과 순위가 보입니다. */
export function QuizRunner(props: RunnerProps) {
  const parsed = useMemo(() => QuizConfig.safeParse(props.config), [props.config]);
  const subs = useCollection(props.data, "submissions");
  const access = accessFor("quiz", "submissions", props.viewer);
  const [mode, setMode] = useState<Mode>({ kind: "intro" });
  const [picks, setPicks] = useState<number[]>([]);

  if (!parsed.success) return <ErrorNote>설정을 읽을 수 없어요.</ErrorNote>;
  const config = parsed.data;
  const { questions } = config;
  if (subs.records === null) {
    return subs.error ? <ErrorNote>{errorText(subs.error)}</ErrorNote> : <Loading />;
  }
  const mine = subs.records.find((r) => r.mine);
  const header = (
    <div className="pt-2 text-center">
      <div className="text-4xl" aria-hidden>
        {config.theme.emoji}
      </div>
      <h1 className="mt-2 text-2xl">{props.title}</h1>
    </div>
  );
  const ranking = (
    <Ranking
      records={subs.records}
      access={access}
      onDelete={(id) => subs.remove(id)}
      error={subs.error}
    />
  );

  if (mine) {
    return (
      <div className="space-y-4">
        {header}
        <MyResult record={mine} questions={questions} />
        {ranking}
      </div>
    );
  }

  if (mode.kind === "ranking") {
    return (
      <div className="space-y-4">
        {header}
        {ranking}
        <Button size="lg" onClick={() => setMode({ kind: "question", index: 0 })}>
          풀어 보기
        </Button>
      </div>
    );
  }

  if (mode.kind === "question") {
    const q = questions[mode.index];
    if (!q) return null;
    return (
      <QuestionStep
        key={mode.index}
        index={mode.index}
        total={questions.length}
        question={q}
        picked={picks[mode.index] ?? null}
        onPick={(c) =>
          setPicks((p) => questions.map((_, i) => (i === mode.index ? c : (p[i] ?? -1))))
        }
        onBack={mode.index > 0 ? () => setMode({ kind: "question", index: mode.index - 1 }) : null}
        onNext={async () => {
          const next = mode.index + 1;
          if (next < questions.length) {
            setMode({ kind: "question", index: next });
            return;
          }
          // 제출하면 내 제출이 목록에 들어와 결과 화면으로 바뀝니다.
          await subs.add({ choices: questions.map((_, i) => picks[i] ?? 0) });
          setMode({ kind: "intro" });
          setPicks([]);
        }}
      />
    );
  }

  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center text-center">
      <div className="text-6xl" aria-hidden>
        {config.theme.emoji}
      </div>
      <h1 className="mt-4 text-3xl leading-tight">{props.title}</h1>
      {config.intro && (
        <p className="mt-3 whitespace-pre-line text-[15px] text-muted">{config.intro}</p>
      )}
      <p className="mt-2 text-sm text-muted">문제 {questions.length}개 · 한 번만 풀 수 있어요</p>
      <div className="mt-8 w-full space-y-2">
        <Button size="lg" onClick={() => setMode({ kind: "question", index: 0 })}>
          풀어 보기
        </Button>
        {(subs.records.length > 0 || props.viewer.canManage) && !access.seesOnlyOwn && (
          <Button size="lg" variant="ghost" onClick={() => setMode({ kind: "ranking" })}>
            순위 보기
          </Button>
        )}
      </div>
    </div>
  );
}

function QuestionStep(props: {
  index: number;
  total: number;
  question: Question;
  picked: number | null;
  onPick: (choice: number) => void;
  onBack: (() => void) | null;
  onNext: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const last = props.index + 1 === props.total;
  const picked = props.picked !== null && props.picked >= 0;

  const next = async () => {
    setBusy(true);
    setErr(null);
    try {
      await props.onNext();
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
      <fieldset className="mt-1">
        <legend className="text-2xl leading-snug">{props.question.text}</legend>
        <div className="mt-5 space-y-2">
          {props.question.choices.map((c, k) => (
            <label
              // biome-ignore lint/suspicious/noArrayIndexKey: 선택지는 순서로 구분
              key={k}
              className={cn(
                "relative flex min-h-12 cursor-pointer items-center gap-3 rounded-md border-2 px-4 py-3 text-[16px] transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40",
                props.picked === k
                  ? "border-accent bg-accent/10 font-semibold"
                  : "border-line bg-surface",
              )}
            >
              <input
                type="radio"
                name={`quiz-${props.index}`}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                checked={props.picked === k}
                disabled={busy}
                onChange={() => props.onPick(k)}
              />
              <span className="break-words">{c}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {err && <div className="mt-3">{<ErrorNote>{err}</ErrorNote>}</div>}
      <div className="mt-6 flex gap-2">
        {props.onBack && (
          <Button variant="secondary" onClick={props.onBack} disabled={busy}>
            이전
          </Button>
        )}
        <Button className="flex-1" onClick={next} disabled={busy || !picked}>
          {last ? "제출하기" : "다음"}
        </Button>
      </div>
    </div>
  );
}

function MyResult(props: { record: AppRecord; questions: readonly Question[] }) {
  const s = submissionOf(props.record);
  return (
    <>
      <Card className="text-center" data-testid="quiz-score">
        <p className="text-sm font-semibold text-accent">내 점수</p>
        <p className="mt-1 font-display text-4xl">
          {s.score} <span className="text-2xl text-muted">/ {s.total}</span>
        </p>
        <p className="mt-1 text-sm text-muted">
          {s.score === s.total && s.total > 0
            ? "다 맞혔어요!"
            : `${s.total}문제 중 ${s.score}개 맞혔어요`}
        </p>
      </Card>
      {s.choices && (
        <Card>
          <h2 className="font-sans text-[15px] font-semibold">정답 확인</h2>
          <ol className="mt-2 space-y-3">
            {props.questions.map((q, i) => {
              const my = s.choices?.[i];
              const answer = s.answers?.[i];
              const ok = s.correct?.[i] ?? my === answer;
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: 문제는 순서로 구분
                <li key={i} className="flex gap-2" data-testid="quiz-review">
                  <span
                    className={cn(
                      "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white",
                      ok ? "bg-accent" : "bg-ink/40",
                    )}
                    role="img"
                    aria-label={ok ? "맞음" : "틀림"}
                  >
                    {ok ? <Check size={14} weight="bold" /> : <X size={14} weight="bold" />}
                  </span>
                  <div className="min-w-0 text-[15px]">
                    <p className="font-semibold">{q.text}</p>
                    <p className="text-muted">
                      내 답: {my !== undefined ? (q.choices[my] ?? "-") : "-"}
                    </p>
                    {!ok && answer !== undefined && (
                      <p className="text-accent">정답: {q.choices[answer] ?? "-"}</p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </Card>
      )}
    </>
  );
}

function Ranking(props: {
  records: readonly AppRecord[];
  access: Access;
  onDelete: (id: string) => Promise<void>;
  error: unknown;
}) {
  const [err, setErr] = useState<string | null>(null);
  const ranked = rankSubmissions(props.records);
  return (
    <Card>
      <h2 className="flex items-center gap-1.5 font-sans text-[15px] font-semibold">
        <Trophy size={18} className="text-accent" /> 순위
      </h2>
      {props.access.seesOnlyOwn && (
        <p className="mt-2 flex items-start gap-2 text-sm text-muted">
          <Lock size={18} className="mt-0.5 shrink-0" />
          '그룹에서만 보기'로 공유된 링크라서 다른 사람의 점수는 보이지 않아요.
        </p>
      )}
      {ranked.length === 0 ? (
        <p className="mt-2 text-sm text-muted">아직 푼 사람이 없어요.</p>
      ) : (
        <ol className="mt-2 divide-y divide-line">
          {ranked.map((x) => (
            <li key={x.record.id} className="flex items-center gap-3 py-2" data-testid="quiz-rank">
              <span
                className={cn(
                  "w-7 shrink-0 text-center font-display text-lg",
                  x.rank === 1 ? "text-accent" : "text-muted",
                )}
              >
                {x.rank}
              </span>
              <span className="min-w-0 flex-1 truncate text-[15px]">
                {x.record.author.name}
                {x.record.author.left && <span className="text-muted"> (나간 멤버)</span>}
                {x.record.mine && (
                  <span className="ml-1.5 rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold text-accent">
                    나
                  </span>
                )}
              </span>
              <span className="shrink-0 text-sm font-semibold">
                {x.score} / {x.total}
              </span>
              {props.access.canDelete(x.record) && (
                <Confirm
                  trigger={
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`${x.record.author.name} 제출 지우기`}
                    >
                      <Trash size={18} />
                    </Button>
                  }
                  title="이 제출을 지울까요?"
                  description="지우면 순위에서 빠지고, 그 사람은 다시 풀 수 있어요."
                  confirmLabel="지우기"
                  danger
                  onConfirm={() => {
                    setErr(null);
                    props.onDelete(x.record.id).catch((e) => setErr(errorText(e)));
                  }}
                />
              )}
            </li>
          ))}
        </ol>
      )}
      {(err || props.error != null) && (
        <div className="mt-2">
          <ErrorNote>{err ?? errorText(props.error)}</ErrorNote>
        </div>
      )}
    </Card>
  );
}
