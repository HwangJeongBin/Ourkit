import type { AppRecord, QuizConfig } from "@ourkit/schema";
import { moveItem } from "../editor-parts";

type Question = QuizConfig["questions"][number];
/** 편집기에서 함께 움직이는 문제와 정답 */
export interface QuizEdit {
  questions: Question[];
  answers: number[];
}

const num = (v: unknown) => (typeof v === "number" ? v : 0);

export function submissionOf(r: AppRecord) {
  const d = r.data;
  return {
    score: num(d.score),
    total: num(d.total),
    choices: Array.isArray(d.choices) ? (d.choices as number[]) : null,
    correct: Array.isArray(d.correct) ? (d.correct as boolean[]) : null,
    answers: Array.isArray(r.reveal?.answers) ? (r.reveal.answers as number[]) : null,
  };
}

export interface Ranked {
  record: AppRecord;
  rank: number;
  score: number;
  total: number;
}

/** 점수 내림차순, 같은 점수면 먼저 낸 순서. 같은 점수는 같은 순위(1 + 더 높은 점수의 수). */
export function rankSubmissions(records: readonly AppRecord[]): Ranked[] {
  const list = records.map((record) => ({ record, ...submissionOf(record) }));
  list.sort(
    (a, b) =>
      b.score - a.score ||
      a.record.createdAt.localeCompare(b.record.createdAt) ||
      a.record.id.localeCompare(b.record.id),
  );
  return list.map((x) => ({
    record: x.record,
    score: x.score,
    total: x.total,
    rank: 1 + list.filter((y) => y.score > x.score).length,
  }));
}

// ── 편집기: 문제를 옮기거나 선택지를 지울 때 정답 번호도 함께 맞춥니다 ──

export const newQuestion = (): Question => ({ text: "", choices: ["", ""] });

export function addQuestion(e: QuizEdit): QuizEdit {
  return { questions: [...e.questions, newQuestion()], answers: [...e.answers, 0] };
}

export function removeQuestion(e: QuizEdit, i: number): QuizEdit {
  return {
    questions: e.questions.filter((_, j) => j !== i),
    answers: e.answers.filter((_, j) => j !== i),
  };
}

export function moveQuestion(e: QuizEdit, i: number, d: -1 | 1): QuizEdit {
  return { questions: moveItem(e.questions, i, d), answers: moveItem(e.answers, i, d) };
}

export function setQuestion(e: QuizEdit, i: number, q: Question): QuizEdit {
  return { ...e, questions: e.questions.map((x, j) => (j === i ? q : x)) };
}

export function setAnswer(e: QuizEdit, i: number, choice: number): QuizEdit {
  return { ...e, answers: e.answers.map((a, j) => (j === i ? choice : a)) };
}

export function addChoice(e: QuizEdit, i: number): QuizEdit {
  const q = e.questions[i];
  return q ? setQuestion(e, i, { ...q, choices: [...q.choices, ""] }) : e;
}

/** 선택지를 지우면: 지운 것이 정답이었으면 첫 선택지로, 뒤쪽이 정답이었으면 번호를 하나 당깁니다. */
export function removeChoice(e: QuizEdit, i: number, c: number): QuizEdit {
  const q = e.questions[i];
  if (!q) return e;
  const next = setQuestion(e, i, { ...q, choices: q.choices.filter((_, k) => k !== c) });
  const a = e.answers[i] ?? 0;
  return setAnswer(next, i, a === c ? 0 : a > c ? a - 1 : a);
}
