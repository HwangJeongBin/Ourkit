import { THEME_IDS } from "@ourkit/tokens";
import { z } from "zod";
import { APP_TITLE_MAX } from "./constants";
import {
  AppTheme,
  type ChecklistConfig,
  EngineId,
  type MessageConfig,
  type QnaConfigInput,
  type QuizConfig,
} from "./engines";

/**
 * 템플릿 = 엔진 + 기본 설정(JSON). 사용자는 템플릿을 골라 문구·질문·디자인만 바꿉니다.
 * 기획서의 MVP 템플릿 6개(엔진 4개).
 */

/**
 * all: 커플·친구·가족 어디에도 딱 맞지 않거나 어느 공간에나 맞는 앱(저녁 메뉴 정하기처럼).
 * 스토어에서는 '기타'로 보이고, 공간의 추천에는 어느 종류에서나 함께 나옵니다.
 */
export const TemplateCategory = z.enum(["couple", "friends", "family", "all"]);
export type TemplateCategory = z.infer<typeof TemplateCategory>;

/** 공간 종류(SpaceKind)의 함께 쓰는 공간 이름과 같게 둡니다. */
export const TEMPLATE_CATEGORY_LABEL: Record<TemplateCategory, string> = {
  couple: "커플",
  friends: "친구·모임",
  family: "가족",
  all: "기타",
};

/** 스토어 분류 칩 순서('전체' 다음). 결정 2026-12-14: 커플·친구·가족 + 범주 밖은 기타. */
export const STORE_CATEGORIES: readonly TemplateCategory[] = ["couple", "friends", "family", "all"];

/**
 * 스토어 칩(결정 2026-12-15): 공간 종류 분류에 더해 '게임' 칩. 게임은 분류와 따로 붙는 표시(game)라
 * 게임이면서 커플·친구 분류에도 그대로 나옵니다. 룰렛·사다리 같은 뽑기 도구는 게임이 아닙니다.
 */
export const StoreFilter = z.union([TemplateCategory, z.literal("game")]);
export type StoreFilter = z.infer<typeof StoreFilter>;
export const STORE_FILTERS: readonly StoreFilter[] = ["game", ...STORE_CATEGORIES];
export const STORE_FILTER_LABEL: Record<StoreFilter, string> = {
  game: "게임",
  ...TEMPLATE_CATEGORY_LABEL,
};

/** 스토어 칩 하나에 들어가는지 */
export function matchesStoreFilter(
  t: Pick<TemplateSummary, "category" | "game">,
  f: StoreFilter,
): boolean {
  return f === "game" ? t.game === true : t.category === f;
}

export const TemplateSummary = z.object({
  id: z.string(),
  engine: EngineId,
  category: TemplateCategory,
  name: z.string(),
  description: z.string(),
  emoji: z.string(),
  /** 스토어 카드 바탕색(프리셋)과 이모지 */
  theme: AppTheme.optional(),
  /** 스토어에 들어온 날(YYYY-MM-DD). 최신순 정렬용 */
  addedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** 이 템플릿으로 만든 앱 수(지운 앱 제외). 스토어 정렬·표시용, 목록 응답에만 */
  uses: z.number().int().min(0).optional(),
  /** 사용자가 올린 앱(id `u-…`)이면 만든 사람 별명. 기본 앱은 없음 */
  creatorNick: z.string().optional(),
  /** 사용자가 올린 앱의 첫 화면 사진 주소(없으면 이모지 카드). 기본 앱은 정적 파일(/thumbs)을 씀 */
  thumb: z.string().optional(),
  /** 스토어 '게임' 칩에 나오는 앱(기록 겨루기·한 폰 둘러앉기 등). 뽑기 도구는 아님 */
  game: z.boolean().optional(),
});
export type TemplateSummary = z.infer<typeof TemplateSummary>;

export const Template = TemplateSummary.extend({
  /** 앱을 만들 때 제목 기본값 */
  title: z.string().max(APP_TITLE_MAX),
  config: z.record(z.unknown()),
  /** 퀴즈 정답 예시처럼 만든 사람이 바꿔 쓸 기본값. 템플릿 자체는 공개 정보입니다. */
  privateConfig: z.record(z.unknown()).optional(),
  /** 앱과 함께 만들 처음 기록(CreateAppInput.seed 와 같은 모양) */
  seed: z.record(z.array(z.record(z.unknown()))).optional(),
  theme: AppTheme,
  /**
   * HTML 템플릿의 코드(GET /templates/:id 응답에만 붙음). 목록 상수에는 두지 않고
   * 서버가 @ourkit/schema/html-templates 에서 채웁니다(웹 번들에 넣지 않으려고).
   */
  html: z.string().optional(),
});
export type Template = z.infer<typeof Template>;

export const TemplateList = z.object({ templates: z.array(TemplateSummary) });
export type TemplateList = z.infer<typeof TemplateList>;

const qnaConfig = (c: QnaConfigInput) => c as Record<string, unknown>;
const checklistConfig = (c: ChecklistConfig) => c as Record<string, unknown>;
const quizConfig = (c: QuizConfig) => c as Record<string, unknown>;
const messageConfig = (c: MessageConfig) => c as Record<string, unknown>;
const items = (...texts: string[]) => ({ items: texts.map((text) => ({ text })) });

const aboutMeTheme: AppTheme = { preset: "lemon", accent: "orange", emoji: "🙋" };
const bucketTheme: AppTheme = { preset: "sky", accent: "blue", emoji: "🎈" };
const quizTheme: AppTheme = { preset: "lavender", accent: "violet", emoji: "🧠" };
const rollingTheme: AppTheme = { preset: "peach", accent: "coral", emoji: "💌" };
const groceryTheme: AppTheme = { preset: "mint", accent: "green", emoji: "🛒" };

/** HTML 템플릿(2-7): 코드는 packages/schema/templates/{id}.html, 설정은 앱 안 ⚙️ 화면에서. */
const htmlTemplate = (
  t: Pick<Template, "id" | "addedAt" | "category" | "name" | "description" | "title" | "game"> & {
    theme: AppTheme;
  },
): Template => ({ ...t, engine: "html", emoji: t.theme.emoji, config: { theme: t.theme } });

export const TEMPLATES: readonly Template[] = [
  // 2026-12-15: 질문 목록을 한 번에 답하던 qna 템플릿을 하루 한 질문 HTML 로 바꿈(같은 자리·같은 id).
  // 예전에 만든 qna 앱은 앱마다 엔진·설정을 따로 갖고 있어 그대로 동작합니다.
  htmlTemplate({
    id: "couple-questions",
    addedAt: "2026-12-15",
    category: "couple",
    name: "오늘의 질문",
    description: "하루 한 질문, 둘 다 답하면 서로의 답이 열려요.",
    title: "오늘의 질문",
    theme: { preset: "blossom", accent: "rose", emoji: "💬" },
  }),
  {
    id: "bucket-list",
    addedAt: "2026-12-04",
    engine: "checklist",
    category: "couple",
    name: "버킷리스트",
    description: "둘이 꼭 해 보고 싶은 일을 적고 하나씩 체크해요.",
    emoji: bucketTheme.emoji,
    title: "우리 둘의 버킷리스트",
    theme: bucketTheme,
    config: checklistConfig({
      intro: "우리 둘이 꼭 해 보고 싶은 것들. 하나씩 이뤄 가요!",
      theme: bucketTheme,
    }),
    seed: items(
      "바다에서 해돋이 보기",
      "둘이서 1박 2일 여행",
      "인생네컷 100장 채우기",
      "같이 요리 클래스 듣기",
      "놀이공원에서 교복 입기",
    ),
  },
  {
    id: "know-me-quiz",
    addedAt: "2026-12-04",
    engine: "quiz",
    category: "friends",
    name: "나를 얼마나 알까 퀴즈",
    description: "나에 대한 퀴즈를 내고 친구들의 점수와 순위를 봐요.",
    emoji: quizTheme.emoji,
    title: "나를 얼마나 알까?",
    theme: quizTheme,
    config: quizConfig({
      intro: "나에 대해 얼마나 알고 있어? 다 풀면 점수와 정답, 순위를 볼 수 있어.",
      theme: quizTheme,
      questions: [
        { text: "내가 제일 좋아하는 음식은?", choices: ["떡볶이", "치킨", "초밥", "마라탕"] },
        {
          text: "쉬는 날 나는 주로 뭘 할까?",
          choices: ["집에서 뒹굴기", "카페 가기", "운동하기", "친구 만나기"],
        },
        { text: "내 MBTI 첫 글자는?", choices: ["E", "I"] },
        { text: "내가 제일 무서워하는 것은?", choices: ["벌레", "높은 곳", "귀신", "치과"] },
        { text: "내가 가장 가 보고 싶은 여행지는?", choices: ["일본", "유럽", "제주도", "동남아"] },
      ],
    }),
    privateConfig: { answers: [0, 0, 0, 0, 0] },
  },
  {
    id: "about-me",
    addedAt: "2026-12-04",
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
  {
    id: "rolling-paper",
    addedAt: "2026-12-04",
    engine: "message",
    category: "family",
    name: "롤링페이퍼",
    description: "가족·친구의 마음을 카드 한 장씩 모아 전해요.",
    emoji: rollingTheme.emoji,
    title: "고마운 마음을 모아요",
    theme: rollingTheme,
    config: messageConfig({
      intro: "축하와 고마운 마음을 한마디씩 남겨 주세요.",
      theme: rollingTheme,
    }),
  },
  {
    id: "grocery-list",
    addedAt: "2026-12-04",
    engine: "checklist",
    category: "family",
    name: "장보기 리스트",
    description: "필요한 걸 적어 두면 장 보는 사람이 체크해요.",
    emoji: groceryTheme.emoji,
    title: "우리 집 장보기",
    theme: groceryTheme,
    config: checklistConfig({
      intro: "필요한 걸 적어 두면 장 보는 사람이 하나씩 체크해요.",
      theme: groceryTheme,
    }),
    seed: items("우유", "계란", "두부"),
  },
  htmlTemplate({
    id: "dinner-menu",
    addedAt: "2026-12-13",
    category: "all",
    name: "저녁 메뉴 정하기",
    description: "당기는 메뉴를 같이 고르고, 못 정하면 룰렛으로 정해요.",
    title: "오늘 저녁 뭐 먹지?",
    theme: { preset: "peach", accent: "orange", emoji: "🍽️" },
  }),
  htmlTemplate({
    id: "balance-game",
    addedAt: "2026-12-06",
    category: "friends",
    name: "밸런스 게임",
    description: "둘 중 하나! 친구들은 뭘 골랐는지 바로 보여요.",
    title: "우리끼리 밸런스 게임",
    theme: { preset: "lavender", accent: "violet", emoji: "⚖️" },
    game: true,
  }),
  htmlTemplate({
    id: "manitto",
    addedAt: "2026-12-06",
    category: "friends",
    name: "마니또",
    description: "짝은 Ourkit이 공정하게 뽑고, 각자 자기 짝만 볼 수 있어요.",
    title: "우리끼리 마니또",
    theme: { preset: "mint", accent: "green", emoji: "🎁" },
  }),
  htmlTemplate({
    id: "trip-prep",
    addedAt: "2026-12-06",
    category: "friends",
    name: "여행 준비 · 정산",
    description: "준비물은 나눠 챙기고, 쓴 돈은 누가 누구에게 보낼지 계산해요.",
    title: "여행 준비 · 정산",
    theme: { preset: "sky", accent: "blue", emoji: "🧳" },
  }),
  htmlTemplate({
    id: "surprise-rolling",
    addedAt: "2026-12-06",
    category: "friends",
    name: "깜짝 롤링페이퍼",
    description: "주인공 몰래 쪽지를 모았다가 그날 축하 화면으로 보여 줘요.",
    title: "깜짝 롤링페이퍼",
    theme: { preset: "blossom", accent: "violet", emoji: "🎂" },
  }),
  htmlTemplate({
    id: "memory-quiz",
    addedAt: "2026-12-06",
    category: "couple",
    name: "추억 퀴즈 · 가로세로",
    description: "우리만 아는 정답으로 퀴즈와 가로세로 낱말 퀴즈를 만들어요.",
    title: "우리 추억 퀴즈",
    theme: { preset: "blossom", accent: "rose", emoji: "🧩" },
  }),
  htmlTemplate({
    id: "time-capsule",
    addedAt: "2026-12-06",
    category: "couple",
    name: "타임캡슐",
    description: "지금 쓴 편지를 정한 날에 함께 열어 봐요.",
    title: "우리의 타임캡슐",
    theme: { preset: "lavender", accent: "indigo", emoji: "⏳" },
  }),
  htmlTemplate({
    id: "heart-together",
    addedAt: "2026-12-07",
    category: "couple",
    name: "같이 보며 하트",
    description: "영화·경기를 따로 보면서도 하트와 반응을 바로 주고받아요.",
    title: "같이 보며 하트",
    theme: { preset: "blossom", accent: "rose", emoji: "💗" },
  }),
  htmlTemplate({
    id: "anniversary",
    addedAt: "2026-12-07",
    category: "couple",
    name: "기념일 D-day · 추억 타임라인",
    description: "함께한 날을 세고, 그날의 추억을 사진과 함께 남겨요.",
    title: "우리의 기념일",
    theme: { preset: "blossom", accent: "rose", emoji: "💞" },
  }),
  htmlTemplate({
    id: "chore-chart",
    addedAt: "2026-12-06",
    category: "family",
    name: "집안일 당번표",
    description: "주마다 당번이 돌아가고, 한 일을 체크하면 수고왕이 나와요.",
    title: "우리집 집안일 당번",
    theme: { preset: "lemon", accent: "orange", emoji: "🧹" },
  }),
  htmlTemplate({
    id: "family-trip",
    addedAt: "2026-12-06",
    category: "family",
    name: "가족 여행 일정표",
    description: "날짜별 일정을 가족이 함께 채우고 D-day를 세요.",
    title: "가족 여행 일정표",
    theme: { preset: "mint", accent: "teal", emoji: "🗺️" },
  }),
  htmlTemplate({
    id: "ladder",
    addedAt: "2026-12-15",
    category: "all",
    name: "사다리 타기",
    description: "이름과 결과를 넣으면 Ourkit이 섞어서 모두에게 같은 사다리를 보여 줘요.",
    title: "사다리 타기",
    theme: { preset: "sky", accent: "blue", emoji: "🪜" },
  }),
  htmlTemplate({
    id: "roulette",
    addedAt: "2026-12-15",
    category: "all",
    name: "룰렛 돌리기",
    description: "선택지를 넣고 돌리면 모두에게 같은 결과가 나와요. 확률도 바꿀 수 있어요.",
    title: "룰렛 돌리기",
    theme: { preset: "lavender", accent: "violet", emoji: "🎡" },
  }),
  htmlTemplate({
    id: "lots",
    addedAt: "2026-12-15",
    category: "all",
    name: "제비뽑기",
    description: "당첨과 꽝 개수를 정하고, 한 사람이 한 장씩 골라 펼쳐요.",
    title: "제비뽑기",
    theme: { preset: "peach", accent: "orange", emoji: "🎟️" },
  }),
  htmlTemplate({
    id: "team-maker",
    addedAt: "2026-12-15",
    category: "all",
    name: "팀·순서 정하기",
    description: "팀 나누기, 발표 순서, 청소 당번까지 공정하게 섞어 정해요.",
    title: "팀·순서 정하기",
    theme: { preset: "mint", accent: "green", emoji: "🧩" },
  }),
  htmlTemplate({
    id: "couple-ledger",
    addedAt: "2026-12-15",
    category: "couple",
    name: "커플 가계부",
    description: "둘이 함께 쓴 데이트 비용을 모아 달마다, 분류마다 한눈에 봐요.",
    title: "커플 가계부",
    theme: { preset: "peach", accent: "coral", emoji: "💰" },
  }),
  htmlTemplate({
    id: "meet-date",
    addedAt: "2026-12-15",
    category: "all",
    name: "약속 날짜 정하기",
    description: "후보 날짜를 고르면 모두 되는 날이 바로 보여요.",
    title: "약속 날짜 정하기",
    theme: { preset: "sky", accent: "blue", emoji: "📅" },
  }),
  htmlTemplate({
    id: "role-cards",
    addedAt: "2026-12-15",
    category: "friends",
    name: "역할 카드",
    description: "마피아·라이어 게임 카드를 나눠 줘요. 각자 자기 카드만 보여요.",
    title: "역할 카드",
    theme: { preset: "lavender", accent: "indigo", emoji: "🃏" },
    game: true,
  }),
  htmlTemplate({
    id: "habit-challenge",
    addedAt: "2026-12-15",
    category: "friends",
    name: "같이 습관 챌린지",
    description: "작은 습관을 같이 정하고 매일 체크하며 서로 응원해요.",
    title: "같이 습관 챌린지",
    theme: { preset: "mint", accent: "teal", emoji: "🔥" },
  }),
  // 2026-12-15 게임(스토어 '게임' 칩): 기록 겨루기 4개는 이번 주·역대 순위, 폭탄 돌리기·업다운은 한 폰 둘러앉기, 텔레파시는 같이 고르기.
  // 손가락 고르기는 룰렛·사다리처럼 뽑기 도구라 게임 칩에 넣지 않아요.
  htmlTemplate({
    id: "reaction",
    addedAt: "2026-12-15",
    category: "all",
    name: "반응속도 테스트",
    description: "초록으로 바뀌는 순간 탭! 이번 주 누가 제일 빠른지 겨뤄요.",
    title: "반응속도 테스트",
    theme: { preset: "sky", accent: "blue", emoji: "⚡" },
    game: true,
  }),
  htmlTemplate({
    id: "ten-seconds",
    addedAt: "2026-12-15",
    category: "all",
    name: "10초 멈추기",
    description: "숫자가 사라져도 정확히 10초에 멈춰 봐요. 차이가 적을수록 1등.",
    title: "10초 멈추기",
    theme: { preset: "mint", accent: "teal", emoji: "⏱️" },
    game: true,
  }),
  htmlTemplate({
    id: "one-to-25",
    addedAt: "2026-12-15",
    category: "all",
    name: "1 to 25",
    description: "뒤섞인 숫자를 1부터 25까지 순서대로! 가장 빠른 사람은?",
    title: "1 to 25",
    theme: { preset: "lavender", accent: "indigo", emoji: "🔢" },
    game: true,
  }),
  htmlTemplate({
    id: "tap-rush",
    addedAt: "2026-12-15",
    category: "all",
    name: "연타 챌린지",
    description: "5초 동안 누가 더 많이 누르나! 손가락 여러 개도 돼요.",
    title: "연타 챌린지",
    theme: { preset: "peach", accent: "orange", emoji: "👆" },
    game: true,
  }),
  htmlTemplate({
    id: "bomb-pass",
    addedAt: "2026-12-15",
    category: "friends",
    name: "폭탄 돌리기",
    description: "주제에 맞는 말을 하고 폰을 넘겨요. 터질 때 든 사람이 벌칙!",
    title: "폭탄 돌리기",
    theme: { preset: "cream", accent: "coral", emoji: "💣" },
    game: true,
  }),
  htmlTemplate({
    id: "up-down",
    addedAt: "2026-12-15",
    category: "friends",
    name: "업다운",
    description: "비밀 숫자를 돌아가며 불러요. UP·DOWN으로 좁혀 가다 부르면 벌칙!",
    title: "업다운",
    theme: { preset: "sky", accent: "indigo", emoji: "🆙" },
    game: true,
  }),
  htmlTemplate({
    id: "telepathy",
    addedAt: "2026-12-15",
    category: "couple",
    name: "텔레파시",
    description: "같은 질문에 몰래 고르고 한꺼번에 공개! 우리 일치율은 몇 %?",
    title: "텔레파시",
    theme: { preset: "blossom", accent: "rose", emoji: "🔮" },
    game: true,
  }),
  htmlTemplate({
    id: "finger-pick",
    addedAt: "2026-12-15",
    category: "friends",
    name: "손가락 고르기",
    description: "폰 하나에 모두 손가락을 올리면 한 명을 골라요. 팀도 나눠요.",
    title: "손가락 고르기",
    theme: { preset: "cream", accent: "orange", emoji: "✋" },
  }),
];

export function findTemplate(id: string): Template | undefined {
  return TEMPLATES.find((t) => t.id === id);
}

export function toTemplateSummary(t: Template): TemplateSummary {
  return {
    id: t.id,
    addedAt: t.addedAt,
    engine: t.engine,
    category: t.category,
    name: t.name,
    description: t.description,
    emoji: t.emoji,
    theme: t.theme,
    ...(t.game ? { game: true } : {}),
  };
}

// ── 공유 미리보기(OG) ─────────────────────────────────────
/** 웹 서버가 /l/{token} 의 OG 태그를 만들 때 쓰는 최소 정보. 기록 데이터는 담지 않습니다. */
export const LinkPreview = z.object({
  title: z.string(),
  description: z.string(),
  emoji: z.string(),
  engine: EngineId,
  /** OG 이미지 배경을 고르는 테마 프리셋 */
  theme: z.enum(THEME_IDS).catch("cream"),
});
export type LinkPreview = z.infer<typeof LinkPreview>;

/** 공개 공간 대표 페이지(/p/…)의 앱 하나: 링크 미리보기와 참여 주소(/l/…) */
export const PublicPageApp = LinkPreview.extend({ url: z.string() });
export type PublicPageApp = z.infer<typeof PublicPageApp>;

/** 로그인 없이 보는 공개 페이지. 링크가 켜져 있고 닫히지 않은 앱만 담깁니다. */
export const PublicPage = z.object({ spaceName: z.string(), apps: z.array(PublicPageApp) });
export type PublicPage = z.infer<typeof PublicPage>;

/**
 * 공간 멤버끼리만 쓰는 기본 HTML 템플릿. 링크로 공유하지 않습니다.
 * 마니또: 멤버끼리 짝을 뽑음, 기념일: 사진은 멤버만, 같이 보며 하트: 방(ourkit.room)은 멤버만,
 * 오늘의 질문: 멤버가 모두 답해야 열림, 역할 카드: 멤버에게 카드를 나눔, 텔레파시: 멤버가 모두 골라야 공개.
 */
export const HTML_MEMBER_ONLY_TEMPLATES: readonly string[] = [
  "manitto",
  "anniversary",
  "heart-together",
  "couple-questions",
  "role-cards",
  "telepathy",
];

/**
 * HTML 앱을 링크로 공유할 수 있는지(설계 6장). 멤버끼리만 쓰는 템플릿(마니또·기념일·같이 보며 하트)만 빠집니다.
 * 직접 만든 HTML 은 별도 실행 주소(4-4, RUN_ORIGIN)에서 돌기 때문에 열었습니다.
 */
export function htmlLinkShareable(source: unknown): boolean {
  if (typeof source !== "string") return false;
  if (!source.startsWith("template:")) return true;
  return !HTML_MEMBER_ONLY_TEMPLATES.includes(source.slice("template:".length));
}

/** 직접 만든(또는 코드를 고친) HTML 앱인지. 링크 화면에 "사용자가 만든 앱"으로 표시합니다. */
export function isUserMadeHtml(engine: string, config: unknown): boolean {
  if (engine !== "html") return false;
  const source = (config as { source?: unknown } | null)?.source;
  return typeof source !== "string" || !source.startsWith("template:");
}

/** 템플릿으로 만든 앱을 링크로 공유할 수 있는지. 기본 엔진 앱은 모두 되고 HTML 은 멤버 전용만 빠짐. */
export function templateLinkShareable(t: Pick<TemplateSummary, "id" | "engine">): boolean {
  return t.engine !== "html" || !HTML_MEMBER_ONLY_TEMPLATES.includes(t.id);
}

/** 이 종류의 공간에 넣을 수 있는지. 공개 공간에는 링크로 공유할 수 있는 앱만 들어갑니다. */
export function templateFitsSpace(
  t: Pick<TemplateSummary, "id" | "engine">,
  kind: "couple" | "friends" | "family" | "public",
): boolean {
  return kind !== "public" || templateLinkShareable(t);
}

/** 많이 쓰는 순(같으면 원래 순서). 스토어와 공간 추천이 함께 씁니다. */
export function byUses<T extends Pick<TemplateSummary, "uses">>(list: readonly T[]): T[] {
  return list
    .map((t, i) => ({ t, i }))
    .sort((a, b) => (b.t.uses ?? 0) - (a.t.uses ?? 0) || a.i - b.i)
    .map((x) => x.t);
}

/** 스토어 정렬(결정 2026-12-14): 인기순(기본)·최신순·이름순 */
export const STORE_SORTS = ["popular", "new", "name"] as const;
export const StoreSort = z.enum(STORE_SORTS);
export type StoreSort = z.infer<typeof StoreSort>;
export const STORE_SORT_LABEL: Record<StoreSort, string> = {
  popular: "인기순",
  new: "최신순",
  name: "이름순",
};

/** 정렬한 새 배열. 같으면 원래 순서(최신순은 같은 날이면 인기순). */
export function sortTemplates<T extends Pick<TemplateSummary, "uses" | "addedAt" | "name">>(
  list: readonly T[],
  sort: StoreSort,
): T[] {
  const popular = byUses(list);
  if (sort === "popular") return popular;
  if (sort === "new") {
    return popular
      .map((t, i) => ({ t, i }))
      .sort((a, b) => b.t.addedAt.localeCompare(a.t.addedAt) || a.i - b.i)
      .map((x) => x.t);
  }
  return [...list].sort((a, b) => a.name.localeCompare(b.name, "ko"));
}

/**
 * 앱 소개 아래 '비슷한 앱'(결정 2026-12-14): 같은 분류(인기순) → 모자라면 어느 공간에나 맞는 '기타' → 그래도 모자라면 나머지 인기순.
 * 자기 자신은 빼고 n개까지.
 */
export function similarTemplates<T extends Pick<TemplateSummary, "id" | "category" | "uses">>(
  list: readonly T[],
  of: Pick<TemplateSummary, "id" | "category">,
  n = 4,
): T[] {
  const rest = byUses(list.filter((t) => t.id !== of.id));
  const rank = (t: T) => (t.category === of.category ? 0 : t.category === "all" ? 1 : 2);
  return rest
    .map((t, i) => ({ t, i }))
    .sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i)
    .slice(0, n)
    .map((x) => x.t);
}

/**
 * 공간 종류에 맞춰 템플릿을 나눕니다(설계: docs/space-kinds-design.md 3장).
 * 함께 쓰는 공간은 그 종류 템플릿과 공통(all) 템플릿을 먼저(`fit`, 종류 것이 앞), 나머지는 아래(`others`).
 * 공개 공간은 링크로 공유할 수 있는 템플릿만 `fit` 에 두고 멤버 전용은 뺍니다.
 */
export function templatesForSpace<T extends Pick<TemplateSummary, "id" | "engine" | "category">>(
  list: readonly T[],
  kind: "couple" | "friends" | "family" | "public",
): { fit: T[]; others: T[] } {
  if (kind === "public") return { fit: list.filter(templateLinkShareable), others: [] };
  return {
    fit: [...list.filter((t) => t.category === kind), ...list.filter((t) => t.category === "all")],
    others: list.filter((t) => t.category !== kind && t.category !== "all"),
  };
}
