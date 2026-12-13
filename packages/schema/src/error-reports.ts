import { z } from "zod";
import { HTML_MAX_BYTES } from "./html";

/**
 * Ourkit에 오류 알리기(설계 docs/usage-logging-design.md 7장, 12장).
 * 사용자가 버튼을 눌러 직접 보낼 때만 오류 내용과 그때의 코드를 받습니다. 자동으로는 보내지 않습니다.
 */

/** 한 사람이 하루에 보낼 수 있는 수 */
export const ERROR_REPORT_DAILY_MAX = 10;
/** 보관 기간. 고쳤든 아니든 이만큼 지나면 지웁니다. */
export const ERROR_REPORT_RETENTION_DAYS = 90;
/** 오류 메시지 하나의 최대 글자 수와 개수 */
export const ERROR_REPORT_MESSAGE_MAX = 500;
export const ERROR_REPORT_ERRORS_MAX = 10;
/** 함께 보내는 설명(AI로 만들기 ①)의 최대 글자 수 */
export const ERROR_REPORT_IDEA_MAX = 1000;
/** 보낸 뒤 사용자가 덧붙이는 한 줄 */
export const ERROR_REPORT_COMMENT_MAX = 500;
/** 고친 뒤 남기는 한마디 */
export const ERROR_REPORT_NOTE_MAX = 200;

/**
 * 어디서 보냈는지.
 * check: 검사 안내("이렇게 고쳐요"), preview: 미리보기 오류, upload: 올리기 실패,
 * repeat: 고치기를 여러 번 한 뒤 "코드를 보내 주시면 볼게요"에 답함,
 * ask: 오류가 안 보여도 "잘 안 되나요?"에서 사용자가 직접 종류를 골라 보냄
 */
export const ErrorReportWhere = z.enum(["check", "preview", "upload", "repeat", "ask"]);
export type ErrorReportWhere = z.infer<typeof ErrorReportWhere>;

/**
 * 무엇이 안 됐나(ask 에서 사용자가 고름).
 * request: 원하는 대로 안 만들어짐(생성 품질), run: 만든 앱이 제대로 안 돌아감(실행 품질),
 * flow: 어떻게 하는지 모르겠음·다음으로 못 넘어감(사용성), other: 그 밖
 */
export const ErrorReportCategory = z.enum(["request", "run", "flow", "other"]);
export type ErrorReportCategory = z.infer<typeof ErrorReportCategory>;

/** 보낼 때 어느 단계였나(① 적기 ② AI 열기 ③ 코드 넣기 ④ 올리기, preview: 미리보기를 연 채) */
export const ErrorReportStep = z.enum(["idea", "ai", "code", "upload", "preview"]);
export type ErrorReportStep = z.infer<typeof ErrorReportStep>;

const Code = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);

export const ErrorReportInput = z
  .object({
    where: ErrorReportWhere,
    category: ErrorReportCategory.optional(),
    step: ErrorReportStep.optional(),
    spaceId: z.string().uuid(),
    /** 이미 있는 앱의 코드를 고치다 보냈을 때 */
    appId: z.string().uuid().optional(),
    /** 그때 검사 항목(CheckCode) */
    issues: z.array(Code).max(20).default([]),
    /** 그때 실행 오류 */
    errors: z
      .array(
        z.object({
          kind: z.string().max(20),
          message: z.string().max(ERROR_REPORT_MESSAGE_MAX),
        }),
      )
      .max(ERROR_REPORT_ERRORS_MAX)
      .default([]),
    /** 올리기 실패면 그 오류 코드 */
    uploadCode: Code.optional(),
    idea: z.string().max(ERROR_REPORT_IDEA_MAX).optional(),
    /** 그때의 코드. ask 는 코드를 넣기 전에도 보낼 수 있어서 없어도 됨 */
    html: z.string().min(1).max(HTML_MAX_BYTES).optional(),
    platform: z.enum(["web", "android", "ios"]),
    appVer: z.string().min(1).max(40),
  })
  .refine((x) => x.where === "ask" || x.html !== undefined, {
    path: ["html"],
    message: "코드가 없어요",
  })
  .refine((x) => x.where !== "ask" || x.category !== undefined, {
    path: ["category"],
    message: "무엇이 안 됐는지 골라 주세요",
  });
export type ErrorReportInput = z.input<typeof ErrorReportInput>;

/** 보낸 뒤 덧붙이는 한 줄 */
export const ErrorReportComment = z.object({
  text: z.string().trim().min(1).max(ERROR_REPORT_COMMENT_MAX),
});
export type ErrorReportComment = z.infer<typeof ErrorReportComment>;

export const ErrorReportCreated = z.object({ id: z.string().uuid() });
export type ErrorReportCreated = z.infer<typeof ErrorReportCreated>;

/** 고쳤다고 아직 알려 드리지 않은 것 */
export const FixedErrorReport = z.object({
  id: z.string().uuid(),
  where: ErrorReportWhere,
  createdAt: z.string(),
  fixedAt: z.string(),
  note: z.string().nullable(),
});
export type FixedErrorReport = z.infer<typeof FixedErrorReport>;
export const FixedErrorReportList = z.object({ items: z.array(FixedErrorReport) });
export type FixedErrorReportList = z.infer<typeof FixedErrorReportList>;
