import { z } from "zod";
import { APP_TITLE_MAX } from "./constants";
import { AppTheme } from "./engines";
import { TemplateCategory } from "./templates";

/**
 * 스토어 2단계: 사용자가 만든 HTML 앱 올리기(설계 docs/store-stage2-design.md).
 * 올린 앱은 운영자가 승인해야 스토어에 보이고, 스토어에서는 템플릿 id `u-{항목 id}` 로 다룹니다.
 */

/** pending: 첫 검수 중, approved: 게시 중, rejected: 첫 신청 반려, hidden: 신고로 숨김, removed: 내림 */
export const StoreItemStatus = z.enum(["pending", "approved", "rejected", "hidden", "removed"]);
export type StoreItemStatus = z.infer<typeof StoreItemStatus>;

/** 한 사람이 동시에 검수 받는 수(첫 신청 + 새 버전) */
export const STORE_PENDING_MAX = 3;
/** 한 사람이 게시해 둘 수 있는 수(게시 중 + 신고로 숨김) */
export const STORE_LIVE_MAX = 10;
export const STORE_NAME_MAX = APP_TITLE_MAX;
export const STORE_DESC_MAX = 80;
export const STORE_NICK_MAX = 20;
export const STORE_REJECT_MAX = 300;
/** 로그인한 서로 다른 신고자가 이만큼 모이면 숨기고 운영자가 확인합니다. */
export const STORE_REPORT_HIDE = 3;

const STORE_ID_PREFIX = "u-";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 스토어 항목 id → 스토어의 템플릿 id */
export const storeTemplateId = (itemId: string) => `${STORE_ID_PREFIX}${itemId}`;

/** 사용자가 올린 앱의 템플릿 id 면 항목 id, 아니면 null */
export function storeItemIdOf(templateId: string | null | undefined): string | null {
  if (!templateId?.startsWith(STORE_ID_PREFIX)) return null;
  const id = templateId.slice(STORE_ID_PREFIX.length);
  return UUID.test(id) ? id.toLowerCase() : null;
}

/** 이모지 한 글자(국기·결합 이모지 포함)를 넉넉히 받습니다. */
const emoji = z
  .string()
  .trim()
  .min(1)
  .max(16)
  .refine((s) => !/[\p{L}\p{N}\s<>]/u.test(s), "이모지 하나를 골라 주세요.");

export const StoreSubmitInput = z
  .object({
    name: z.string().trim().min(1).max(STORE_NAME_MAX),
    description: z.string().trim().min(1).max(STORE_DESC_MAX),
    emoji,
    category: TemplateCategory,
    nick: z.string().trim().min(1).max(STORE_NICK_MAX),
    /** 내가 만든 앱이고, 다른 사람의 이름·사진·연락처가 없다는 확인 */
    agree: z.literal(true),
  })
  .strict();
export type StoreSubmitInput = z.input<typeof StoreSubmitInput>;

/** 신청 화면에 보이는 정보(앱 메뉴·스토어 '내 앱 올리기') */
export const StoreCandidate = z.object({
  appId: z.string().uuid(),
  spaceId: z.string().uuid(),
  spaceName: z.string(),
  title: z.string(),
  theme: AppTheme.nullable(),
  /** 비밀 블록이 있는 앱이면 true(스토어 사본에는 빠짐) */
  hasSecrets: z.boolean(),
  /** 이미 올린 항목(있으면 '새 버전 올리기') */
  item: z
    .object({
      id: z.string().uuid(),
      status: StoreItemStatus,
      pending: z.boolean(),
      name: z.string(),
      description: z.string(),
      emoji: z.string(),
      category: TemplateCategory,
      nick: z.string(),
    })
    .nullable(),
});
export type StoreCandidate = z.infer<typeof StoreCandidate>;
export const StoreCandidateList = z.object({
  items: z.array(StoreCandidate),
  /** 신청 창 별명 기본값(내 표시 이름) */
  defaultNick: z.string(),
});
export type StoreCandidateList = z.infer<typeof StoreCandidateList>;

/** 내가 올린 앱 하나(내 정보 > 스토어에 올린 앱) */
export const MyStoreItem = z.object({
  id: z.string().uuid(),
  status: StoreItemStatus,
  /** 새 버전(또는 첫 신청)이 검수 중이면 true */
  pending: z.boolean(),
  name: z.string(),
  emoji: z.string(),
  category: TemplateCategory,
  nick: z.string(),
  /** 원본 앱(지웠으면 null) */
  appId: z.string().uuid().nullable(),
  spaceId: z.string().uuid().nullable(),
  /** 마지막 반려 사유 */
  rejectReason: z.string().nullable(),
  uses: z.number().int().min(0),
  createdAt: z.string(),
  approvedAt: z.string().nullable(),
});
export type MyStoreItem = z.infer<typeof MyStoreItem>;
export const MyStoreItemList = z.object({ items: z.array(MyStoreItem) });
export type MyStoreItemList = z.infer<typeof MyStoreItemList>;

export const StoreSubmitResult = z.object({ id: z.string().uuid(), status: StoreItemStatus });
export type StoreSubmitResult = z.infer<typeof StoreSubmitResult>;

/** 홈에서 한 번 보여 줄 검수 결과 */
export const StoreResult = z.object({
  id: z.string().uuid(),
  name: z.string(),
  emoji: z.string(),
  /** approved: 올라감, rejected: 반려(첫 신청 또는 새 버전), removed: 운영자가 내림 */
  outcome: z.enum(["approved", "rejected", "removed"]),
  reason: z.string().nullable(),
});
export type StoreResult = z.infer<typeof StoreResult>;
export const StoreResultList = z.object({ items: z.array(StoreResult) });
export type StoreResultList = z.infer<typeof StoreResultList>;

// ── 운영자 검수함 ──

export const AdminStoreFilter = z.enum(["review", "hidden", "live", "done"]);
export type AdminStoreFilter = z.infer<typeof AdminStoreFilter>;
export const ADMIN_STORE_FILTER_LABEL: Record<AdminStoreFilter, string> = {
  review: "검수 대기",
  hidden: "신고로 숨김",
  live: "게시 중",
  done: "반려·내림",
};

export const AdminStoreItem = z.object({
  id: z.string().uuid(),
  status: StoreItemStatus,
  pending: z.boolean(),
  /** 검수 중인 쪽(없으면 게시 중인 쪽) 정보 */
  name: z.string(),
  description: z.string(),
  emoji: z.string(),
  category: TemplateCategory,
  nick: z.string(),
  version: z.number().int(),
  /** 운영자가 마지막으로 확인한 뒤 들어온 신고 수 */
  reports: z.number().int(),
  hasThumb: z.boolean(),
  submittedAt: z.string(),
  approvedAt: z.string().nullable(),
});
export type AdminStoreItem = z.infer<typeof AdminStoreItem>;
export const AdminStoreList = z.object({ items: z.array(AdminStoreItem) });
export type AdminStoreList = z.infer<typeof AdminStoreList>;

export const AdminStoreDetail = AdminStoreItem.extend({
  /** 검수 중인 코드(없으면 게시 중인 코드) */
  html: z.string(),
  /** 게시 중인 쪽 정보(새 버전 검수 중일 때 비교용, 없으면 null) */
  live: z
    .object({ name: z.string(), description: z.string(), emoji: z.string(), nick: z.string() })
    .nullable(),
  reportList: z.array(
    z.object({ reason: z.string(), detail: z.string().nullable(), createdAt: z.string() }),
  ),
});
export type AdminStoreDetail = z.infer<typeof AdminStoreDetail>;

export const AdminRejectInput = z
  .object({ reason: z.string().trim().min(1).max(STORE_REJECT_MAX) })
  .strict();
export type AdminRejectInput = z.infer<typeof AdminRejectInput>;
