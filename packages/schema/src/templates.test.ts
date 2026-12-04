import { describe, expect, it } from "vitest";
import { APP_SEED_MAX } from "./apps";
import {
  ENGINES,
  ENGINE_CONFIG,
  QuizConfig,
  QuizPrivateConfig,
  RECORD_INPUT,
  gradeQuiz,
} from "./engines";
import { TEMPLATES } from "./templates";

describe("템플릿", () => {
  it("모든 템플릿 설정이 자기 엔진의 설정 스키마를 통과", () => {
    for (const t of TEMPLATES) {
      const r = ENGINE_CONFIG[t.engine].config.safeParse(t.config);
      expect(r.success, `${t.id}: ${JSON.stringify(r.error?.issues)}`).toBe(true);
      const spec = ENGINE_CONFIG[t.engine].privateConfig;
      if (spec) expect(spec.safeParse(t.privateConfig).success, t.id).toBe(true);
      else expect(t.privateConfig, t.id).toBeUndefined();
    }
  });

  it("처음 기록은 엔진에 있는 컬렉션이고 기록 입력 형식에 맞음", () => {
    for (const t of TEMPLATES) {
      const seed = t.seed ?? {};
      const total = Object.values(seed).reduce((n, list) => n + list.length, 0);
      expect(total).toBeLessThanOrEqual(APP_SEED_MAX);
      for (const [name, list] of Object.entries(seed)) {
        expect(ENGINES[t.engine].collections[name], `${t.id}/${name}`).toBeDefined();
        for (const rec of list) {
          expect(RECORD_INPUT[`${t.engine}/${name}`]?.add.safeParse(rec).success).toBe(true);
        }
      }
    }
  });

  it("퀴즈 템플릿의 정답 수가 문제 수와 같고 선택지 안에 있음", () => {
    for (const t of TEMPLATES.filter((x) => x.engine === "quiz")) {
      const qs = QuizConfig.parse(t.config).questions;
      const { answers } = QuizPrivateConfig.parse(t.privateConfig);
      expect(answers).toHaveLength(qs.length);
      answers.forEach((a, i) => expect(a).toBeLessThan(qs[i]?.choices.length ?? 0));
    }
  });

  it("기획서의 6개(엔진 4개 모두 사용), id 가 겹치지 않음", () => {
    expect(TEMPLATES).toHaveLength(6);
    expect(new Set(TEMPLATES.map((t) => t.engine))).toEqual(
      new Set(["qna", "checklist", "quiz", "message"]),
    );
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
  });
});

describe("퀴즈 채점", () => {
  it("맞힌 수와 문항별 정답 여부", () => {
    expect(gradeQuiz([1, 0, 2], [1, 1, 2])).toEqual({
      choices: [1, 1, 2],
      correct: [true, false, true],
      score: 2,
      total: 3,
    });
  });
});
