import { z } from "zod";
import { SpaceKind } from "./api";

/**
 * 의견 보내기와 템플릿 요청(4+1). 로그인한 사람이 직접 적어 보낸 글만 받습니다.
 * 운영자가 답하면 다음 방문 때 홈에서 한 번 보여 줍니다(오류 알리기 '고쳤어요'와 같은 흐름).
 */

/** 한 사람이 하루에 보낼 수 있는 수 */
export const FEEDBACK_DAILY_MAX = 10;
/** 글 길이 */
export const FEEDBACK_TEXT_MAX = 1000;
/** 운영자 답 길이 */
export const FEEDBACK_REPLY_MAX = 300;
/** 보관 기간. 답했든 아니든 이만큼 지나면 지웁니다. */
export const FEEDBACK_RETENTION_DAYS = 365;

/** template: 원하는 템플릿, idea: 바라는 기능, bad: 불편한 점, good: 좋았던 점 */
export const FeedbackKind = z.enum(["template", "idea", "bad", "good"]);
export type FeedbackKind = z.infer<typeof FeedbackKind>;
export const FEEDBACK_KIND_LABEL: Record<FeedbackKind, string> = {
  template: "원하는 템플릿",
  idea: "있으면 좋겠어요",
  bad: "불편해요",
  good: "좋았어요",
};

export const FeedbackInput = z.object({
  kind: FeedbackKind,
  text: z.string().trim().min(1).max(FEEDBACK_TEXT_MAX),
  /** 템플릿 요청을 보낸 공간의 종류(템플릿 목록에서 왔을 때) */
  spaceKind: SpaceKind.optional(),
  /** 어느 화면에서 왔는지(templates, account 등) */
  from: z
    .string()
    .regex(/^[a-z][a-zA-Z0-9_-]{0,39}$/)
    .optional(),
  platform: z.enum(["web", "android", "ios"]),
  appVer: z.string().min(1).max(40),
});
export type FeedbackInput = z.input<typeof FeedbackInput>;

export const FeedbackCreated = z.object({ id: z.string().uuid() });
export type FeedbackCreated = z.infer<typeof FeedbackCreated>;

/** 답이 왔지만 아직 보여 드리지 않은 것 */
export const FeedbackReply = z.object({
  id: z.string().uuid(),
  kind: FeedbackKind,
  /** 보낸 글 앞부분 */
  text: z.string(),
  createdAt: z.string(),
  repliedAt: z.string(),
  reply: z.string(),
});
export type FeedbackReply = z.infer<typeof FeedbackReply>;
export const FeedbackReplyList = z.object({ items: z.array(FeedbackReply) });
export type FeedbackReplyList = z.infer<typeof FeedbackReplyList>;
