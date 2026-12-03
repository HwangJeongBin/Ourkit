import { ACCENT_IDS, THEME_IDS } from "@ourkit/tokens";
import { z } from "zod";

/**
 * 엔진 매니페스트.
 * 컬렉션마다 누가(멤버 / 링크 참여자) 무엇을(읽기·추가·수정·삭제) 할 수 있는지 선언합니다.
 * 서버(apps/api)가 매 요청마다 이 선언으로 권한을 확인하고, 웹·앱은 같은 선언으로 버튼을 숨깁니다.
 * 세부 화면 설정(config) 스키마는 엔진을 만드는 3·4단계에서 채웁니다.
 */

export const EngineId = z.enum(["qna", "checklist", "quiz", "message"]);
export type EngineId = z.infer<typeof EngineId>;

/** 링크 참여자 권한 단계. 체크리스트에서만 고를 수 있고, 다른 엔진은 고정입니다. */
export const LinkLevel = z.enum(["view", "check", "check_add"]);
export type LinkLevel = z.infer<typeof LinkLevel>;

/** 공개 범위: group = 공간 멤버만 모두 보고 링크 참여자는 자기 것만, public = 링크 참여자도 모두 봄 */
export const LinkVisibility = z.enum(["group", "public"]);
export type LinkVisibility = z.infer<typeof LinkVisibility>;

export const NicknameMode = z.enum(["off", "optional", "required"]);
export type NicknameMode = z.infer<typeof NicknameMode>;

/** none: 못 함, own: 자기가 쓴 것만, any: 모두 */
export type Reach = "none" | "own" | "any";

export interface CollectionAccess {
  /** visibility: 링크 공개 범위가 public 이면 모두, group 이면 자기 것만 */
  read: "all" | "own" | "visibility";
  add: boolean;
  update: Reach;
  /** update 가 any 일 때, 남이 쓴 기록에서 바꿀 수 있는 필드(없으면 전부) */
  updateOthersFields?: readonly string[];
  delete: Reach;
}

export interface CollectionManifest {
  /** 공간 멤버(만든 사람·편집자 포함). 만든 사람·편집자는 여기에 더해 모든 기록을 지울 수 있습니다. */
  member: CollectionAccess;
  /** 링크 참여자. 체크리스트만 권한 단계(level)에 따라 달라집니다. */
  link: (level: LinkLevel) => CollectionAccess;
  /** 한 사람이 한 번만 추가할 수 있음(퀴즈 1인 1회) */
  onePerAuthor?: boolean;
}

export interface EngineManifest {
  id: EngineId;
  collections: Record<string, CollectionManifest>;
  /** 링크 참여자 권한 단계를 배포자가 고를 수 있는지 */
  linkLevels: readonly LinkLevel[] | null;
  /** 링크를 처음 만들 때 기본 닉네임 설정 */
  defaultNicknameMode: NicknameMode;
}

const fixed = (a: CollectionAccess) => () => a;

const answersLike: CollectionManifest = {
  member: { read: "all", add: true, update: "own", delete: "own" },
  link: fixed({ read: "visibility", add: true, update: "own", delete: "own" }),
};

export const ENGINES: Record<EngineId, EngineManifest> = {
  qna: {
    id: "qna",
    collections: { answers: answersLike },
    linkLevels: null,
    defaultNicknameMode: "optional",
  },
  checklist: {
    id: "checklist",
    collections: {
      items: {
        member: { read: "all", add: true, update: "any", delete: "any" },
        link: (level) => {
          if (level === "view") return { read: "all", add: false, update: "none", delete: "none" };
          // 남(멤버 포함)이 만든 항목은 체크만, 내가 추가한 항목은 내용도 고치고 지울 수 있음
          return {
            read: "all",
            add: level === "check_add",
            update: "any",
            updateOthersFields: ["done"],
            delete: level === "check_add" ? "own" : "none",
          };
        },
      },
    },
    linkLevels: ["view", "check", "check_add"],
    defaultNicknameMode: "optional",
  },
  quiz: {
    id: "quiz",
    collections: {
      submissions: {
        member: { read: "all", add: true, update: "none", delete: "none" },
        link: fixed({ read: "visibility", add: true, update: "none", delete: "none" }),
        onePerAuthor: true,
      },
    },
    linkLevels: null,
    defaultNicknameMode: "required",
  },
  message: {
    id: "message",
    collections: { messages: answersLike },
    linkLevels: null,
    defaultNicknameMode: "optional",
  },
};

/** 링크 참여자가 쓰기를 하려면 닉네임이 꼭 있어야 하는지 */
export function linkWriteNeedsNickname(
  engine: EngineId,
  link: { nicknameMode: NicknameMode; level: LinkLevel },
) {
  if (link.nicknameMode === "required") return true;
  // 체크리스트에서 체크 이상을 허용하면 누가 체크했는지 보여야 하므로 닉네임 필수
  return engine === "checklist" && link.level !== "view";
}

// ── 엔진별 설정·기록 형식 ─────────────────────────────────
// 기록 형식은 서버가 저장 전에 검사합니다. 서버가 채우는 필드(체크한 사람, 점수 등)는 입력에 없습니다.

const text = (max: number) => z.string().trim().min(1).max(max);
const anyConfig = z.record(z.unknown());

/** 디자인 바꾸기: 테마 프리셋 + 강조색 + 대표 이모지(이미지 업로드 없음). 모든 엔진 공통. */
export const AppTheme = z
  .object({
    preset: z.enum(THEME_IDS),
    accent: z.enum(ACCENT_IDS),
    emoji: z.string().trim().min(1).max(16),
  })
  .strict();
export type AppTheme = z.infer<typeof AppTheme>;
export const DEFAULT_THEME: AppTheme = { preset: "cream", accent: "coral", emoji: "✨" };

/** 질문·답변 엔진의 질문 id. 답변이 이 id 로 질문을 가리키므로, 질문 문구를 고쳐도 답이 따라갑니다. */
export const QNA_QUESTION_ID = /^[a-z0-9]{1,12}$/;
export const QNA_QUESTIONS_MAX = 50;
export const QNA_ANSWER_MAX = 1000;

export const QnaConfig = z
  .object({
    /** 첫 화면 안내 문구 */
    intro: z.string().trim().max(300).default(""),
    questions: z
      .array(z.object({ id: z.string().regex(QNA_QUESTION_ID), text: text(200) }).strict())
      .min(1, "질문을 하나 이상 넣어 주세요.")
      .max(QNA_QUESTIONS_MAX)
      .refine((qs) => new Set(qs.map((q) => q.id)).size === qs.length, "질문 id 가 겹칩니다."),
    theme: AppTheme.default(DEFAULT_THEME),
  })
  .strict();
export type QnaConfig = z.infer<typeof QnaConfig>;
export type QnaConfigInput = z.input<typeof QnaConfig>;

export const QuizConfig = z
  .object({
    questions: z
      .array(z.object({ text: text(200), choices: z.array(text(100)).min(2).max(6) }).strict())
      .min(1)
      .max(30),
  })
  .passthrough();
export type QuizConfig = z.infer<typeof QuizConfig>;

/** 퀴즈 정답. 만든 사람·편집자만 볼 수 있고, 참여자에게는 제출한 뒤에만 공개합니다. */
export const QuizPrivateConfig = z.object({ answers: z.array(z.number().int().min(0)) }).strict();
export type QuizPrivateConfig = z.infer<typeof QuizPrivateConfig>;

export const ENGINE_CONFIG: Record<
  EngineId,
  { config: z.ZodTypeAny; privateConfig: z.ZodTypeAny | null }
> = {
  qna: { config: QnaConfig, privateConfig: null },
  checklist: { config: anyConfig, privateConfig: null },
  quiz: { config: QuizConfig, privateConfig: QuizPrivateConfig },
  message: { config: anyConfig, privateConfig: null },
};

export const RECORD_INPUT: Record<string, { add: z.ZodTypeAny; patch: z.ZodTypeAny | null }> = {
  "qna/answers": {
    add: z.object({ questionId: text(64), text: text(QNA_ANSWER_MAX) }).strict(),
    patch: z.object({ text: text(QNA_ANSWER_MAX) }).strict(),
  },
  "checklist/items": {
    add: z.object({ text: text(100) }).strict(),
    patch: z
      .object({ text: text(100).optional(), done: z.boolean().optional() })
      .strict()
      .refine((v) => v.text !== undefined || v.done !== undefined, "바꿀 값이 없습니다."),
  },
  "quiz/submissions": {
    add: z.object({ choices: z.array(z.number().int().min(0).max(5)).max(30) }).strict(),
    patch: null,
  },
  "message/messages": {
    add: z.object({ text: text(1000), style: z.string().max(20).optional() }).strict(),
    patch: z
      .object({ text: text(1000).optional(), style: z.string().max(20).optional() })
      .strict()
      .refine((v) => Object.keys(v).length > 0, "바꿀 값이 없습니다."),
  },
};
