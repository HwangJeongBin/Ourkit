import { z } from "zod";
import { APP_TITLE_MAX, NICKNAME_MAX } from "./constants";
import { AppTheme, EngineId, LinkLevel, LinkVisibility, NicknameMode } from "./engines";

const isoDate = z.string().datetime({ offset: true });
const title = z.string().trim().min(1).max(APP_TITLE_MAX);
const jsonObject = z.record(z.unknown());

// ── 앱 ──────────────────────────────────────────────────
/** creator: 만든 사람, editor: 편집자, member: 그 밖의 공간 멤버 */
export const AppRole = z.enum(["creator", "editor", "member"]);
export type AppRole = z.infer<typeof AppRole>;

export const AppSummary = z.object({
  id: z.string().uuid(),
  spaceId: z.string().uuid(),
  engine: EngineId,
  templateId: z.string().nullable(),
  title: z.string(),
  creatorId: z.string().uuid(),
  myRole: AppRole,
  linkEnabled: z.boolean(),
  /** 공간 앱 목록에서만: 링크가 켜져 있고 닫히지 않았을 때의 주소 */
  linkUrl: z.string().nullable().optional(),
  /** 공간 앱 목록에서만: 링크로 참여한 사람 수(링크를 새로 만들기 전 참여자 포함) */
  participantCount: z.number().int().nonnegative().optional(),
  version: z.number().int(),
  createdAt: isoDate,
  updatedAt: isoDate,
  /**
   * 깜짝 숨김 중이면(공개 시각 전) 주인공과 공개 시각. forMe 면 내가 주인공이라
   * 제목·템플릿은 가려져 있고 앱을 열 수 없습니다. 끝났거나 없으면 null.
   */
  surprise: z
    .object({ userId: z.string().uuid(), revealAt: isoDate, forMe: z.boolean() })
    .nullable()
    .default(null),
  /** 설정의 테마(대표 이모지·색). 공간 화면 앱 아이콘에 씀. 없거나 깜짝 주인공에게는 null. */
  theme: AppTheme.nullable().default(null),
});
export type AppSummary = z.infer<typeof AppSummary>;

export const AppDetail = AppSummary.extend({
  config: jsonObject,
  /** 만든 사람·편집자에게만 내려옵니다(퀴즈 정답 등). */
  privateConfig: jsonObject.nullable(),
});
export type AppDetail = z.infer<typeof AppDetail>;

export const AppList = z.object({ apps: z.array(AppSummary) });
export type AppList = z.infer<typeof AppList>;

export const CreateAppInput = z
  .object({
    engine: EngineId,
    templateId: z.string().max(64).optional(),
    title,
    config: jsonObject.default({}),
    privateConfig: jsonObject.optional(),
    /** 앱과 함께 만들 처음 기록(컬렉션 → 기록 입력). 체크리스트의 처음 항목 등. 만든 사람이 쓴 기록이 됩니다. */
    seed: z.record(z.array(jsonObject)).optional(),
    /** engine 이 html 일 때만: 올릴 HTML 한 파일(비밀 블록은 서버가 떼어 냄) */
    html: z
      .string()
      .min(1)
      .max(1024 * 1024)
      .optional(),
  })
  .strict();
export type CreateAppInput = z.input<typeof CreateAppInput>;
/** 앱을 만들 때 함께 넣을 수 있는 처음 기록 수(모든 컬렉션 합) */
export const APP_SEED_MAX = 30;

export const UpdateAppInput = z
  .object({
    /** 마지막으로 읽은 버전. 그사이 다른 사람이 고쳤으면 409 conflict 로 덮어쓰기를 막습니다. */
    version: z.number().int(),
    title: title.optional(),
    config: jsonObject.optional(),
    privateConfig: jsonObject.optional(),
  })
  .strict();
export type UpdateAppInput = z.infer<typeof UpdateAppInput>;

// ── 편집자 ──────────────────────────────────────────────
export const AppEditor = z.object({
  userId: z.string().uuid(),
  displayName: z.string(),
  addedAt: isoDate,
});
export const AppEditorList = z.object({ editors: z.array(AppEditor) });
export type AppEditorList = z.infer<typeof AppEditorList>;

// ── 링크 설정 ────────────────────────────────────────────
export const LinkSettings = z.object({
  enabled: z.boolean(),
  visibility: LinkVisibility,
  nicknameMode: NicknameMode,
  /** 링크 참여자 권한 단계. 고를 수 없는 엔진은 null */
  level: LinkLevel.nullable(),
  /** 링크를 한 번도 켜지 않았으면 null */
  url: z.string().url().nullable(),
  token: z.string().nullable(),
  /** 신고가 쌓여 운영자가 닫아 둔 링크. 확인 전까지 만든 사람도 다시 켤 수 없음 */
  blocked: z.boolean(),
});
export type LinkSettings = z.infer<typeof LinkSettings>;

export const UpdateLinkInput = z
  .object({
    enabled: z.boolean().optional(),
    visibility: LinkVisibility.optional(),
    nicknameMode: NicknameMode.optional(),
    level: LinkLevel.optional(),
  })
  .strict();
export type UpdateLinkInput = z.infer<typeof UpdateLinkInput>;

// ── 공개 링크 신고(Apple 1.2) ─────────────────────────────
export const REPORT_REASONS = ["spam", "abuse", "sexual", "privacy", "other"] as const;
export const ReportReason = z.enum(REPORT_REASONS);
export type ReportReason = z.infer<typeof ReportReason>;
export const REPORT_REASON_LABEL: Record<ReportReason, string> = {
  spam: "스팸·광고",
  abuse: "괴롭힘·혐오",
  sexual: "성적인 내용",
  privacy: "개인정보 노출",
  other: "기타",
};
/** 서로 다른 신고자가 이만큼 모이면 링크를 잠시 닫습니다(운영자 확인 전까지). */
export const REPORT_BLOCK_THRESHOLD = 3;
export const ReportInput = z
  .object({
    reason: ReportReason,
    detail: z.string().trim().max(500).optional(),
  })
  .strict();
export type ReportInput = z.infer<typeof ReportInput>;

// ── 링크 참여(비회원) ─────────────────────────────────────
export const LinkAppInfo = z.object({
  title: z.string(),
  engine: EngineId,
  /** 템플릿으로 만든 앱이면 그 id(공개 정보, 사용 기록용). 템플릿은 누구나 볼 수 있습니다. */
  templateId: z.string().nullable(),
  config: jsonObject,
  visibility: LinkVisibility,
  nicknameMode: NicknameMode,
  level: LinkLevel.nullable(),
  /** 이 브라우저(또는 토큰)가 이미 참여했으면 내 정보 */
  me: z.object({ name: z.string(), nickname: z.string().nullable() }).nullable(),
});
export type LinkAppInfo = z.infer<typeof LinkAppInfo>;

export const JoinLinkInput = z
  .object({ nickname: z.string().trim().min(1).max(NICKNAME_MAX).optional() })
  .strict();
export type JoinLinkInput = z.infer<typeof JoinLinkInput>;

export const JoinLinkResult = z.object({
  /** 앱·WebView 는 이 값을 x-ourkit-participant 헤더로 보냅니다. 웹은 쿠키로도 받습니다. */
  participantToken: z.string(),
  name: z.string(),
});
export type JoinLinkResult = z.infer<typeof JoinLinkResult>;

// ── 앱 데이터 (SDK 표면: storage / collection) ─────────────
export const RecordAuthor = z.object({
  kind: z.enum(["member", "participant"]),
  /** 멤버일 때만. 링크 참여자의 내부 id 는 내려보내지 않습니다. */
  userId: z.string().uuid().nullable(),
  name: z.string(),
  /** 공간을 나간 멤버 */
  left: z.boolean(),
});
export type RecordAuthor = z.infer<typeof RecordAuthor>;

export const AppRecord = z.object({
  id: z.string().uuid(),
  collection: z.string(),
  data: jsonObject,
  author: RecordAuthor,
  mine: z.boolean(),
  createdAt: isoDate,
  updatedAt: isoDate,
  /** after 커서로 이어 받을 때 삭제된 기록은 deleted=true 로만 내려옵니다. */
  deleted: z.boolean(),
  /** 엔진이 덧붙이는 값(예: 퀴즈를 제출한 사람에게만 정답) */
  reveal: jsonObject.nullable(),
});
export type AppRecord = z.infer<typeof AppRecord>;

export const RecordPage = z.object({
  records: z.array(AppRecord),
  /** 다음 요청의 after 에 넣습니다. 새 기록이 없으면 받은 값과 같습니다. */
  cursor: z.string().nullable(),
  hasMore: z.boolean(),
});
export type RecordPage = z.infer<typeof RecordPage>;

export const KvScope = z.enum(["shared", "me"]);
export type KvScope = z.infer<typeof KvScope>;

export const KvValue = z.object({ key: z.string(), value: z.unknown().nullable() });
export type KvValue = z.infer<typeof KvValue>;

export const PutKvInput = z.object({ value: z.unknown() }).strict();
export type PutKvInput = z.infer<typeof PutKvInput>;

// ── HTML 앱 연결 다리(2-3) ─────────────────────────────────
/** localStorage 대체품의 저장 내용(사람마다 하나). 빈 객체를 넣으면 지웁니다. */
export const LocalItems = z.record(z.string());
export type LocalItems = z.infer<typeof LocalItems>;
export const LocalValue = z.object({ items: LocalItems });
export type LocalValue = z.infer<typeof LocalValue>;
export const PutLocalInput = z.object({ items: LocalItems }).strict();
export type PutLocalInput = z.infer<typeof PutLocalInput>;

/** 앱을 쓰는 사람 이름(내부 id 는 HTML 에 넘기지 않음) */
export const DataMember = z.object({ name: z.string(), isMe: z.boolean() });
export const DataMemberList = z.object({ members: z.array(DataMember) });
export type DataMemberList = z.infer<typeof DataMemberList>;

export const SubmitScoreInput = z
  .object({
    score: z.number().finite().min(-1e12).max(1e12),
    lowerIsBetter: z.boolean().default(false),
  })
  .strict();
export type SubmitScoreInput = z.input<typeof SubmitScoreInput>;
/** best: 남아 있는 내 최고 점수, improved: 이번 점수로 바뀌었는지 */
export const ScoreSubmitResult = z.object({ best: z.number(), improved: z.boolean() });
export type ScoreSubmitResult = z.infer<typeof ScoreSubmitResult>;
export const ScoreEntry = z.object({
  rank: z.number().int(),
  name: z.string(),
  score: z.number(),
  isMe: z.boolean(),
});
export const ScoreBoard = z.object({ scores: z.array(ScoreEntry) });
export type ScoreBoard = z.infer<typeof ScoreBoard>;

// ── HTML 앱 비밀(2-4): 정답 확인·잠긴 내용 ─────────────
export const SecretCheckInput = z.object({ answer: z.string().max(500) }).strict();
export type SecretCheckInput = z.infer<typeof SecretCheckInput>;
export const SecretCheckResult = z.object({ correct: z.boolean() });
export type SecretCheckResult = z.infer<typeof SecretCheckResult>;

/** 열렸으면 content, 아직이면 언제 열리는지(until)·어떤 정답을 맞히면 열리는지(needs) */
export const LockedResult = z.union([
  z.object({ open: z.literal(true), content: z.string() }),
  z.object({ open: z.literal(false), until: z.string().nullable(), needs: z.string().nullable() }),
]);
export type LockedResult = z.infer<typeof LockedResult>;

// ── 깜짝 숨김·뽑기(2-5) ─────────────
/** 깜짝 숨김 정하기. 공개 시각은 지금 이후 1년 안. */
export const SetSurpriseInput = z
  .object({ userId: z.string().uuid(), revealAt: z.string().datetime({ offset: true }) })
  .strict();
export type SetSurpriseInput = z.infer<typeof SetSurpriseInput>;

export const DRAW_KEY = /^[A-Za-z0-9_-]{1,40}$/;
export const PickInput = z
  .object({
    candidates: z.array(z.string().min(1).max(100)).min(1).max(100),
    count: z.number().int().min(1).max(100),
  })
  .strict();
export type PickInput = z.infer<typeof PickInput>;
export const ManittoResult = z.object({ giveTo: z.string().nullable() });
export type ManittoResult = z.infer<typeof ManittoResult>;
export const PickResult = z.object({ result: z.array(z.string()) });
export type PickResult = z.infer<typeof PickResult>;
/** 나눠 주기에서 단어로 바뀌는 자리(라이어 게임: 서버가 words 중 하나를 몰래 골라 넣음) */
export const DEAL_WORD = "{단어}";
/**
 * 역할 나눠 주기(2026-12-15): 지금 공간 멤버에게 cards 를 한 장씩 섞어 주고 남는 사람은 rest.
 * words 가 있으면 서버가 하나를 골라 카드의 {단어} 자리에 넣습니다(고른 단어는 어떤 응답에도 따로 나가지 않음).
 */
export const DealInput = z
  .object({
    cards: z.array(z.string().min(1).max(60)).min(1).max(50),
    rest: z.string().min(1).max(60),
    words: z.array(z.string().min(1).max(40)).min(1).max(300).optional(),
  })
  .strict();
export type DealInput = z.infer<typeof DealInput>;
/** 내 카드만. 나눈 뒤에 들어온 사람은 null. total 은 카드를 받은 사람 수 */
export const DealResult = z.object({ card: z.string().nullable(), total: z.number().int() });
export type DealResult = z.infer<typeof DealResult>;

// ── 사진(⑤, 설계 11장) ─────────────
export const PhotoInfo = z.object({
  id: z.string(),
  type: z.string(),
  size: z.number(),
  author: z.object({ name: z.string(), isMe: z.boolean() }),
  /** 내가 지울 수 있는지(올린 사람·앱 만든 사람) */
  canRemove: z.boolean(),
  createdAt: z.string(),
});
export type PhotoInfo = z.infer<typeof PhotoInfo>;
export const PhotoList = z.object({ photos: z.array(PhotoInfo) });
export const PhotoUploadResult = z.object({ id: z.string() });
export type PhotoList = z.infer<typeof PhotoList>;
