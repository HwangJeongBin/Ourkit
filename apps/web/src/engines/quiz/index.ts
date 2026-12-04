import { QuizConfig, QuizPrivateConfig, gradeQuiz } from "@ourkit/schema";
import type { EngineUi } from "../types";
import { type QuizDraft, QuizEditor, validateQuizDraft } from "./editor";
import { QuizRunner } from "./runner";

export const quizUi: EngineUi<QuizDraft> = {
  Runner: QuizRunner,
  Editor: QuizEditor,
  toDraft: (s) => {
    const config = QuizConfig.parse(s.config);
    const key = QuizPrivateConfig.safeParse(s.privateConfig);
    // 정답이 없거나 문제 수와 맞지 않으면 첫 선택지로 채웁니다(저장 전에 다시 고르게 됨).
    const answers = config.questions.map((q, i) => {
      const a = key.success ? key.data.answers[i] : undefined;
      return a !== undefined && a < q.choices.length ? a : 0;
    });
    return { title: s.title, config, privateConfig: { answers }, seed: null };
  },
  validate: validateQuizDraft,
  toBody: (d) => ({ config: d.config, privateConfig: d.privateConfig }),
  preview: (d) => ({
    hooks: {
      submissions: {
        add: (input) => ({
          data: gradeQuiz(d.privateConfig.answers, (input.choices as number[]) ?? []),
          reveal: { answers: d.privateConfig.answers },
        }),
      },
    },
  }),
  privacy: {
    group: "내 점수는 이 앱을 만든 그룹과 나만 볼 수 있어요.",
    public: "내 점수는 이 링크로 들어온 모두가 순위에서 볼 수 있어요.",
  },
};
