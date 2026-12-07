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
  "ticket_invalid",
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
export const Me = z.object({
  id: z.string().uuid(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
});
export type Me = z.infer<typeof Me>;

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
  })
  .strict();
export type DevLoginInput = z.input<typeof DevLoginInput>;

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

export const Space = z.object({
  id: z.string().uuid(),
  name: z.string(),
  ownerId: z.string().uuid(),
  myRole: SpaceRole,
  memberCount: z.number().int(),
  createdAt: isoDate,
});
export type Space = z.infer<typeof Space>;

export const SpaceList = z.object({ spaces: z.array(Space) });
export type SpaceList = z.infer<typeof SpaceList>;

export const CreateSpaceInput = z.object({ name: spaceName }).strict();
export type CreateSpaceInput = z.infer<typeof CreateSpaceInput>;

export const UpdateSpaceInput = z.object({ name: spaceName }).strict();
export type UpdateSpaceInput = z.infer<typeof UpdateSpaceInput>;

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
