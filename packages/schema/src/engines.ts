import { ACCENT_IDS, THEME_IDS } from "@ourkit/tokens";
import { z } from "zod";

/**
 * 엔진 매니페스트.
 * 컬렉션마다 누가(멤버 / 링크 참여자) 무엇을(읽기·추가·수정·삭제) 할 수 있는지 선언합니다.
 * 서버(apps/api)가 매 요청마다 이 선언으로 권한을 확인하고, 웹·앱은 같은 선언으로 버튼을 숨깁니다.
 */

/** html: 사용자가 올린 HTML 한 파일(2단계). 나머지는 Ourkit이 만든 엔진입니다. */
export const EngineId = z.enum(["qna", "checklist", "quiz", "message", "html"]);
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
  // HTML 앱의 컬렉션은 HTML이 이름을 정하고, 모든 이름에 HTML_COLLECTION 규칙을 씁니다.
  html: {
    id: "html",
    collections: {},
    linkLevels: null,
    defaultNicknameMode: "required",
  },
};

/**
 * HTML 앱의 모든 컬렉션에 같은 규칙(설계 5장): 멤버는 모두 읽고 추가, 내가 쓴 것만 고치고 지움.
 * 링크 참여자는 공개 범위만큼 읽고 추가, 내가 쓴 것만.
 */
export const HTML_COLLECTION: CollectionManifest = answersLike;
/**
 * HTML 이 고르는 컬렉션·점수판 이름. 글자나 숫자로 시작해야 합니다.
 * _ 로 시작하는 이름은 Ourkit 이 씁니다(점수판은 _scores:{이름} 컬렉션).
 */
export const HTML_NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,39}$/u;
/** HTML 앱 기록 입력: JSON 객체면 무엇이든(크기는 RECORD_MAX_BYTES). 고칠 때는 받은 키만 덮어씀. */
export const HTML_RECORD_INPUT = z.record(z.unknown());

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

// ── 체크리스트 ──
export const CHECKLIST_ITEM_MAX = 100;
/** 템플릿·편집기에서 앱을 만들 때 함께 넣는 처음 항목 수 */
export const CHECKLIST_SEED_MAX = 30;

export const ChecklistConfig = z
  .object({
    intro: z.string().trim().max(300).default(""),
    theme: AppTheme.default(DEFAULT_THEME),
  })
  .strict();
export type ChecklistConfig = z.infer<typeof ChecklistConfig>;

// ── 퀴즈 ──
export const QUIZ_QUESTIONS_MAX = 30;
export const QUIZ_CHOICES_MIN = 2;
export const QUIZ_CHOICES_MAX = 6;

export const QuizConfig = z
  .object({
    intro: z.string().trim().max(300).default(""),
    questions: z
      .array(
        z
          .object({
            text: text(200),
            choices: z
              .array(text(100))
              .min(QUIZ_CHOICES_MIN, "선택지는 2개 이상이어야 해요.")
              .max(QUIZ_CHOICES_MAX),
          })
          .strict(),
      )
      .min(1, "문제를 하나 이상 넣어 주세요.")
      .max(QUIZ_QUESTIONS_MAX),
    theme: AppTheme.default(DEFAULT_THEME),
  })
  .strict();
export type QuizConfig = z.infer<typeof QuizConfig>;

/** 퀴즈 정답. 만든 사람·편집자만 볼 수 있고, 참여자에게는 제출한 뒤에만 공개합니다. */
export const QuizPrivateConfig = z.object({ answers: z.array(z.number().int().min(0)) }).strict();
export type QuizPrivateConfig = z.infer<typeof QuizPrivateConfig>;

/** 서버가 채점해 저장하는 제출 기록. 남의 제출은 score·total 만 보입니다. */
export const QuizSubmission = z.object({
  choices: z.array(z.number().int()).optional(),
  correct: z.array(z.boolean()).optional(),
  score: z.number().int(),
  total: z.number().int(),
});
export type QuizSubmission = z.infer<typeof QuizSubmission>;

/** 서버 채점과 같은 규칙(편집기 미리보기에서도 씀) */
export function gradeQuiz(answers: readonly number[], choices: readonly number[]) {
  const correct = answers.map((a, i) => choices[i] === a);
  return {
    choices: [...choices],
    correct,
    score: correct.filter(Boolean).length,
    total: answers.length,
  };
}

// ── 메시지 모으기 ──
export const MESSAGE_MAX = 1000;
/** 메시지 카드 색 */
export const MESSAGE_STYLES = ["yellow", "pink", "blue", "green", "purple"] as const;
export const MessageStyle = z.enum(MESSAGE_STYLES);
export type MessageStyle = z.infer<typeof MessageStyle>;

export const MessageConfig = z
  .object({
    intro: z.string().trim().max(300).default(""),
    theme: AppTheme.default(DEFAULT_THEME),
  })
  .strict();
export type MessageConfig = z.infer<typeof MessageConfig>;

// ── HTML 앱 ──
/** 비밀 정답·잠긴 내용의 키(HTML 에서 ourkit.secret.check("q1", ...) 처럼 씀) */
export const HTML_SECRET_KEY = /^[A-Za-z0-9_-]{1,40}$/;
const secretKey = z.string().regex(HTML_SECRET_KEY, "키는 영문·숫자·_·- 40자 이내여야 해요.");

/**
 * HTML 의 비밀 블록(<script type="application/ourkit-secrets">)에서 떼어 낸 값.
 * apps.private_config 에 보관하고, 실행되는 HTML 에는 남기지 않습니다.
 */
export const HtmlSecrets = z
  .object({
    /**
     * 정답(여러 개 허용). 비교할 때 공백·대소문자를 무시합니다.
     * AI가 정답 칸을 비워 두는 일이 있어(검증 앱 3) 빈 값은 거절하지 않고 "정답 없음"(늘 틀림)으로 둡니다.
     * 올리기 전 검사가 이를 알려 줍니다.
     */
    answers: z
      .record(
        secretKey,
        z
          .union([z.string().trim().max(200), z.array(z.string().trim().max(200)).max(20)])
          .transform((v) => (Array.isArray(v) ? v : [v]).filter((x) => x.length > 0)),
      )
      .default({}),
    /** 잠긴 내용: openAt 이 지나거나, or 에 적은 정답을 맞히면 열립니다. */
    locked: z
      .record(
        secretKey,
        z
          .object({
            content: text(8000),
            openAt: z
              .string()
              .refine((v) => !Number.isNaN(Date.parse(v)), "날짜 형식이 아니에요.")
              .optional(),
            or: secretKey.optional(),
          })
          .strict(),
      )
      .default({}),
  })
  .strict();
export type HtmlSecrets = z.infer<typeof HtmlSecrets>;

/**
 * HTML 앱 설정. versionId·source·usesLocalStorage 는 서버만 씁니다(PATCH 로 바꿀 수 없음).
 * source: "user" = 사용자가 올린 HTML, "template:{id}" = 고치지 않은 기본 템플릿.
 */
/** 깜짝 숨김(설계 4장 ⑨): 주인공은 공개 시각 전까지 이 앱을 열 수 없습니다. */
export const AppSurprise = z
  .object({ userId: z.string().uuid(), revealAt: z.string().datetime({ offset: true }) })
  .strict();
export type AppSurprise = z.infer<typeof AppSurprise>;

export const HtmlConfig = z
  .object({
    versionId: z.string().uuid(),
    source: z.string().regex(/^(user|template:[a-z0-9-]{1,64})$/),
    usesLocalStorage: z.boolean(),
    theme: AppTheme.default(DEFAULT_THEME),
    surprise: AppSurprise.optional(),
  })
  .strict();
export type HtmlConfig = z.infer<typeof HtmlConfig>;

export const ENGINE_CONFIG: Record<
  EngineId,
  { config: z.ZodTypeAny; privateConfig: z.ZodTypeAny | null }
> = {
  qna: { config: QnaConfig, privateConfig: null },
  checklist: { config: ChecklistConfig, privateConfig: null },
  quiz: { config: QuizConfig, privateConfig: QuizPrivateConfig },
  message: { config: MessageConfig, privateConfig: null },
  html: { config: HtmlConfig, privateConfig: HtmlSecrets },
};

export const RECORD_INPUT: Record<string, { add: z.ZodTypeAny; patch: z.ZodTypeAny | null }> = {
  "qna/answers": {
    add: z.object({ questionId: text(64), text: text(QNA_ANSWER_MAX) }).strict(),
    patch: z.object({ text: text(QNA_ANSWER_MAX) }).strict(),
  },
  "checklist/items": {
    add: z.object({ text: text(CHECKLIST_ITEM_MAX) }).strict(),
    patch: z
      .object({ text: text(CHECKLIST_ITEM_MAX).optional(), done: z.boolean().optional() })
      .strict()
      .refine((v) => v.text !== undefined || v.done !== undefined, "바꿀 값이 없습니다."),
  },
  "quiz/submissions": {
    add: z
      .object({
        choices: z
          .array(
            z
              .number()
              .int()
              .min(0)
              .max(QUIZ_CHOICES_MAX - 1),
          )
          .max(QUIZ_QUESTIONS_MAX),
      })
      .strict(),
    patch: null,
  },
  "message/messages": {
    add: z.object({ text: text(MESSAGE_MAX), style: MessageStyle.optional() }).strict(),
    patch: z
      .object({ text: text(MESSAGE_MAX).optional(), style: MessageStyle.optional() })
      .strict()
      .refine((v) => Object.keys(v).length > 0, "바꿀 값이 없습니다."),
  },
};
