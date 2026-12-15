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

/**
 * template: 원하는 템플릿, idea: 바라는 기능, bad: 불편한 점, good: 좋았던 점,
 * fix: 쓰고 있는 기본 템플릿을 이렇게 고쳐 달라는 요청(templateId 가 꼭 붙음).
 */
export const FeedbackKind = z.enum(["template", "idea", "bad", "good", "fix"]);
export type FeedbackKind = z.infer<typeof FeedbackKind>;
export const FEEDBACK_KIND_LABEL: Record<FeedbackKind, string> = {
  template: "원하는 템플릿",
  idea: "있으면 좋겠어요",
  bad: "불편해요",
  good: "좋았어요",
  fix: "템플릿 고쳐 주세요",
};

/** 의견 화면에서 고르는 종류(fix 는 앱 메뉴·스토어 앱 소개에서 템플릿을 정해 들어올 때만) */
export const FEEDBACK_PICKABLE_KINDS: readonly FeedbackKind[] = ["template", "idea", "bad", "good"];

/** 고쳐 달라고 할 수 있는 템플릿: Ourkit 기본 템플릿만(사용자가 스토어에 올린 앱 u-… 은 만든 사람 몫) */
export function templateFixable(templateId: string | null | undefined): templateId is string {
  return !!templateId && !templateId.startsWith("u-");
}

/** 기본 템플릿 id 모양(소문자·숫자·붙임표) */
const FixTemplateId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);

export const FeedbackInput = z
  .object({
    kind: FeedbackKind,
    text: z.string().trim().min(1).max(FEEDBACK_TEXT_MAX),
    /** 템플릿 요청을 보낸 공간의 종류(템플릿 목록에서 왔을 때) */
    spaceKind: SpaceKind.optional(),
    /** 어느 화면에서 왔는지(templates, account 등) */
    from: z
      .string()
      .regex(/^[a-z][a-zA-Z0-9_-]{0,39}$/)
      .optional(),
    /** 고쳐 달라는 템플릿(kind 가 fix 일 때만, 그때는 꼭) */
    templateId: FixTemplateId.optional(),
    platform: z.enum(["web", "android", "ios"]),
    appVer: z.string().min(1).max(40),
  })
  .refine((x) => (x.kind === "fix") === (x.templateId !== undefined), {
    message: "fix 는 templateId 와 함께, 다른 종류에는 templateId 를 붙이지 않아요",
    path: ["templateId"],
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
