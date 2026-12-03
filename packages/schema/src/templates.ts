import { z } from "zod";
import { APP_TITLE_MAX } from "./constants";
import { AppTheme, EngineId, type QnaConfigInput } from "./engines";

/**
 * 템플릿 = 엔진 + 기본 설정(JSON). 사용자는 템플릿을 골라 문구·질문·디자인만 바꿉니다.
 * 3단계는 질문·답변 템플릿 2개, 나머지 4개는 엔진과 함께 4단계에서 추가합니다.
 */

export const TemplateCategory = z.enum(["couple", "friends", "family"]);
export type TemplateCategory = z.infer<typeof TemplateCategory>;

export const TEMPLATE_CATEGORY_LABEL: Record<TemplateCategory, string> = {
  couple: "커플",
  friends: "친구",
  family: "가족",
};

export const TemplateSummary = z.object({
  id: z.string(),
  engine: EngineId,
  category: TemplateCategory,
  name: z.string(),
  description: z.string(),
  emoji: z.string(),
});
export type TemplateSummary = z.infer<typeof TemplateSummary>;

export const Template = TemplateSummary.extend({
  /** 앱을 만들 때 제목 기본값 */
  title: z.string().max(APP_TITLE_MAX),
  config: z.record(z.unknown()),
  theme: AppTheme,
});
export type Template = z.infer<typeof Template>;

export const TemplateList = z.object({ templates: z.array(TemplateSummary) });
export type TemplateList = z.infer<typeof TemplateList>;

const qnaConfig = (c: QnaConfigInput) => c as Record<string, unknown>;

const coupleTheme: AppTheme = { preset: "blossom", accent: "rose", emoji: "💞" };
const aboutMeTheme: AppTheme = { preset: "lemon", accent: "orange", emoji: "🙋" };

export const TEMPLATES: readonly Template[] = [
  {
    id: "couple-questions",
    engine: "qna",
    category: "couple",
    name: "커플 질문 기록",
    description: "서로에 대한 질문에 답하고 차곡차곡 쌓아 가요.",
    emoji: coupleTheme.emoji,
    title: "우리 둘의 질문 노트",
    theme: coupleTheme,
    config: qnaConfig({
      intro: "서로에 대한 질문에 답해 봐요. 답은 우리 둘만 볼 수 있어요.",
      theme: coupleTheme,
      questions: [
        { id: "q1", text: "우리가 처음 만난 날, 가장 기억에 남는 장면은?" },
        { id: "q2", text: "요즘 나에게 고마웠던 순간 하나" },
        { id: "q3", text: "같이 꼭 가 보고 싶은 곳은?" },
        { id: "q4", text: "내가 가장 귀여워 보일 때는?" },
        { id: "q5", text: "10년 뒤 우리는 어떤 모습일까?" },
      ],
    }),
  },
  {
    id: "about-me",
    engine: "qna",
    category: "friends",
    name: "나에 대해 답해줘",
    description: "친구들이 보는 나는 어떤 사람일까? 링크로 답을 모아요.",
    emoji: aboutMeTheme.emoji,
    title: "나에 대해 답해줘",
    theme: aboutMeTheme,
    config: qnaConfig({
      intro: "솔직하게 답해 줘! 닉네임 없이도 답할 수 있어.",
      theme: aboutMeTheme,
      questions: [
        { id: "q1", text: "나의 첫인상은 어땠어?" },
        { id: "q2", text: "나를 한 단어로 표현하면?" },
        { id: "q3", text: "나랑 가장 잘 어울리는 음식은?" },
        { id: "q4", text: "나와의 추억 중 기억에 남는 것" },
        { id: "q5", text: "나에게 하고 싶은 말 한마디" },
      ],
    }),
  },
];

export function findTemplate(id: string): Template | undefined {
  return TEMPLATES.find((t) => t.id === id);
}

export function toTemplateSummary(t: Template): TemplateSummary {
  return {
    id: t.id,
    engine: t.engine,
    category: t.category,
    name: t.name,
    description: t.description,
    emoji: t.emoji,
  };
}

// ── 공유 미리보기(OG) ─────────────────────────────────────
/** 웹 서버가 /l/{token} 의 OG 태그를 만들 때 쓰는 최소 정보. 기록 데이터는 담지 않습니다. */
export const LinkPreview = z.object({
  title: z.string(),
  description: z.string(),
  emoji: z.string(),
  engine: EngineId,
});
export type LinkPreview = z.infer<typeof LinkPreview>;
