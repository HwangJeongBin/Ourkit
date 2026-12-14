import { z } from "zod";
import { DISPLAY_NAME_MAX, SPACE_NAME_MAX } from "./constants";

/** API 오류 응답. 권한이 없는 리소스는 존재를 숨기려고 not_found 로 응답합니다. */
export const ErrorCode = z.enum([
  "unauthorized",
  "forbidden",
  "not_found",
  "bad_request",
  "invalid_origin",
  "space_full",
  "invite_invalid",
  "public_space",
  "ticket_invalid",
  "review_code_invalid",
  "store_gone",
  "store_hidden",
  "store_pending_max",
  "store_live_max",
  "under_14",
  "conflict",
  "payload_too_large",
  "quota_exceeded",
  "nickname_required",
  "link_blocked",
  "participant_required",
  "rate_limited",
  "unavailable",
  "internal",
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const ApiErrorBody = z.object({
  error: z.object({ code: ErrorCode, message: z.string() }),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBody>;

const isoDate = z.string().datetime({ offset: true });
const displayName = z.string().trim().min(1).max(DISPLAY_NAME_MAX);
const spaceName = z.string().trim().min(1).max(SPACE_NAME_MAX);

// ── 사용자 ──────────────────────────────────────────────
/**
 * 나이 구간(결정 2026-12-14). 생년월일은 첫 로그인 때 직접 넣고, 서버가 한국 시간 기준 만 나이로 나눕니다.
 * unknown: 아직 안 넣음(넣기 전에는 다른 화면을 쓸 수 없음), teen: 만 14~17세, adult: 만 18세 이상.
 * 만 14세 미만은 넣는 순간 계정을 지우므로 이 값이 없습니다.
 */
export const AgeGroup = z.enum(["unknown", "teen", "adult"]);
export type AgeGroup = z.infer<typeof AgeGroup>;

export const Me = z.object({
  id: z.string().uuid(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  ageGroup: AgeGroup,
});
export type Me = z.infer<typeof Me>;

/** 생년월일 넣기. 한 번만 받습니다(이미 있으면 conflict). */
export const SetBirthDateInput = z
  .object({ birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })
  .strict();
export type SetBirthDateInput = z.infer<typeof SetBirthDateInput>;

export const UpdateMeInput = z.object({ displayName }).strict();
export type UpdateMeInput = z.infer<typeof UpdateMeInput>;

/** 회원 탈퇴. 실수로 부르지 않게 confirm: true 가 있어야 합니다. */
export const DeleteMeInput = z.object({ confirm: z.literal(true) }).strict();
export type DeleteMeInput = z.infer<typeof DeleteMeInput>;

// ── 개발용 로그인 ────────────────────────────────────────
export const DevLoginInput = z
  .object({
    /** 같은 이름이면 같은 개발용 사용자로 로그인됩니다. */
    name: displayName,
    /** cookie: 웹처럼 쿠키를 받음, token: 앱처럼 응답 본문으로 토큰을 받음 */
    mode: z.enum(["cookie", "token"]).default("cookie"),
    /** 처음 만들 때 넣을 생년월일. 빼면 성인(2000-01-01), null 이면 비워 둠(생년월일 화면 시험용). */
    birthDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
  })
  .strict();
export type DevLoginInput = z.input<typeof DevLoginInput>;

/** 스토어 심사용 로그인(운영 비밀 값 REVIEW_LOGIN_CODE 가 있을 때만). 정해 둔 심사 계정 하나로 들어갑니다. */
export const ReviewLoginInput = z
  .object({
    code: z.string().trim().min(1).max(200),
    mode: z.enum(["cookie", "token"]).default("cookie"),
  })
  .strict();
export type ReviewLoginInput = z.input<typeof ReviewLoginInput>;

export const LoginResult = z.object({
  user: Me,
  /** mode=token 일 때만 내려옵니다. */
  sessionToken: z.string().optional(),
});
export type LoginResult = z.infer<typeof LoginResult>;

// ── 앱 로그인 복귀(4-2) ─────────────────────────────────
/** 카카오 로그인을 마친 서버가 앱을 부르는 주소. 뒤에 ?ticket=…(또는 ?error=…)&next=… 가 붙습니다. */
export const APP_AUTH_URL = "ourkit://auth";
export const LOGIN_TICKET_TTL_MS = 60 * 1000;
const base64url = (min: number, max: number) =>
  z
    .string()
    .min(min)
    .max(max)
    .regex(/^[A-Za-z0-9_-]+$/);
/** PKCE 처럼: 앱이 verifier 를 만들어 두고 start 에는 challenge(=SHA-256, base64url 43자)만 보냅니다. */
export const PKCE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const AppLoginInput = z
  .object({
    ticket: base64url(1, 64),
    verifier: base64url(43, 128),
  })
  .strict();
export type AppLoginInput = z.infer<typeof AppLoginInput>;

// ── 공간 ────────────────────────────────────────────────
export const SpaceRole = z.enum(["owner", "member"]);
export type SpaceRole = z.infer<typeof SpaceRole>;

/**
 * 공간 종류(설계: docs/space-kinds-design.md). couple·friends·family 는 초대한 회원끼리 쓰는
 * 함께 쓰는 공간이고, public 은 만든 사람이 관리하며 링크로 누구나 참여하는 공개 공간입니다.
 * 함께 쓰는 공간끼리는 바꿀 수 있지만, 함께 쓰는 공간 ↔ 공개 공간은 바꾸지 않습니다.
 */
export const SpaceKind = z.enum(["couple", "friends", "family", "public"]);
export type SpaceKind = z.infer<typeof SpaceKind>;
export const GroupSpaceKind = z.enum(["couple", "friends", "family"]);
export type GroupSpaceKind = z.infer<typeof GroupSpaceKind>;
export const SPACE_KIND_LABEL: Record<SpaceKind, string> = {
  couple: "커플",
  friends: "친구·모임",
  family: "가족",
  public: "누구나",
};
/** 종류를 보내지 않는 예전 앱 화면이 만든 공간의 종류 */
export const DEFAULT_SPACE_KIND: SpaceKind = "friends";
export const isGroupSpace = (k: SpaceKind) => k !== "public";

export const Space = z.object({
  id: z.string().uuid(),
  name: z.string(),
  ownerId: z.string().uuid(),
  kind: SpaceKind,
  myRole: SpaceRole,
  memberCount: z.number().int(),
  /** 지우지 않은 앱 수. 예전 서버 응답에는 없어서 0 */
  appCount: z.number().int().default(0),
  createdAt: isoDate,
});
export type Space = z.infer<typeof Space>;

export const SpaceList = z.object({ spaces: z.array(Space) });
export type SpaceList = z.infer<typeof SpaceList>;

export const CreateSpaceInput = z
  .object({ name: spaceName, kind: SpaceKind.default(DEFAULT_SPACE_KIND) })
  .strict();
export type CreateSpaceInput = z.infer<typeof CreateSpaceInput>;

/** 이름·종류 바꾸기(소유자만). 종류는 함께 쓰는 공간끼리만 바꿀 수 있습니다. */
export const UpdateSpaceInput = z
  .object({ name: spaceName.optional(), kind: GroupSpaceKind.optional() })
  .strict()
  .refine((v) => v.name !== undefined || v.kind !== undefined, { message: "바꿀 값이 없습니다." });
export type UpdateSpaceInput = z.infer<typeof UpdateSpaceInput>;

/** 공개 공간 대표 페이지(/p/…) 설정. 꺼져 있으면 url 은 null. */
export const SpacePage = z.object({ enabled: z.boolean(), url: z.string().nullable() });
export type SpacePage = z.infer<typeof SpacePage>;

/** 공개 페이지 켜기·끄기(소유자만). regenerate 면 새 주소를 만들어 예전 주소는 열리지 않게 합니다. */
export const UpdateSpacePageInput = z
  .object({ enabled: z.boolean(), regenerate: z.boolean().default(false) })
  .strict();
export type UpdateSpacePageInput = z.infer<typeof UpdateSpacePageInput>;

export const SpaceMember = z.object({
  userId: z.string().uuid(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  role: SpaceRole,
  joinedAt: isoDate,
});
export type SpaceMember = z.infer<typeof SpaceMember>;

export const SpaceMemberList = z.object({ members: z.array(SpaceMember) });
export type SpaceMemberList = z.infer<typeof SpaceMemberList>;

export const LeaveSpaceResult = z.object({
  /** 마지막 멤버가 나가서 공간이 삭제되었는지 */
  spaceDeleted: z.boolean(),
  /** 소유자가 나가서 소유권을 넘겨받은 사용자 */
  newOwnerId: z.string().uuid().nullable(),
});
export type LeaveSpaceResult = z.infer<typeof LeaveSpaceResult>;

// ── 초대 ────────────────────────────────────────────────
export const CreatedInvite = z.object({
  id: z.string().uuid(),
  /** 원문 토큰은 만들 때 한 번만 내려옵니다(서버에는 해시만 저장). */
  token: z.string(),
  url: z.string().url(),
  expiresAt: isoDate,
});
export type CreatedInvite = z.infer<typeof CreatedInvite>;

export const InvitePreview = z.object({
  spaceName: z.string(),
  memberCount: z.number().int(),
  maxMembers: z.number().int(),
  invitedBy: z.string(),
  expiresAt: isoDate,
});
export type InvitePreview = z.infer<typeof InvitePreview>;

export const AcceptInviteResult = z.object({
  spaceId: z.string().uuid(),
  alreadyMember: z.boolean(),
});
export type AcceptInviteResult = z.infer<typeof AcceptInviteResult>;

export const Ok = z.object({ ok: z.literal(true) });
export type Ok = z.infer<typeof Ok>;
