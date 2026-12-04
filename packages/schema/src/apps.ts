import { z } from "zod";
import { APP_TITLE_MAX, NICKNAME_MAX } from "./constants";
import { EngineId, LinkLevel, LinkVisibility, NicknameMode } from "./engines";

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
  version: z.number().int(),
  createdAt: isoDate,
  updatedAt: isoDate,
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

// ── 링크 참여(비회원) ─────────────────────────────────────
export const LinkAppInfo = z.object({
  title: z.string(),
  engine: EngineId,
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
