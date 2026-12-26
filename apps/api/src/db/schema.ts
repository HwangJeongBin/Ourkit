import type {
  AppTheme,
  EngineId,
  ErrorReportCategory,
  ErrorReportStep,
  ErrorReportWhere,
  FeedbackKind,
  LinkLevel,
  LinkVisibility,
  NicknameMode,
  SpaceKind,
  StoreItemStatus,
  TemplateCategory,
} from "@ourkit/schema";
import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  displayName: text("display_name").notNull(),
  avatarUrl: text("avatar_url"),
  /** 생년월일 'YYYY-MM-DD'(결정 2026-12-14: 첫 로그인 때 직접 입력, 한 번 넣으면 앱에서 못 바꿈). 비어 있으면 아직 안 넣음. */
  birthDate: date("birth_date", { mode: "string" }),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** 로그인 수단. 한 사용자가 여러 수단(카카오, 나중에 구글·Apple)을 가질 수 있습니다. */
export const authIdentities = pgTable(
  "auth_identities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").$type<"kakao" | "dev" | "review">().notNull(),
    providerUserId: text("provider_user_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("auth_identities_provider_uid").on(t.provider, t.providerUserId),
    index("auth_identities_user_idx").on(t.userId),
  ],
);

/** 세션. id 는 토큰의 SHA-256 해시이며, 원문 토큰은 저장하지 않습니다. */
export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    client: text("client").$type<"web" | "app">().notNull(),
    createdAt: createdAt(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const spaces = pgTable("spaces", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** 공간 종류. 기존 공간과 종류를 보내지 않는 예전 앱은 friends(친구·모임). docs/space-kinds-design.md */
  kind: text("kind").$type<SpaceKind>().notNull().default("friends"),
  /** 공개 공간 대표 페이지(/p/…) 주소. 다시 만들 수 있어 원문을 저장합니다(공개 링크와 같음). */
  pageToken: text("page_token").unique(),
  ownerId: uuid("owner_id")
    .notNull()
    .references(() => users.id),
  createdAt: createdAt(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

/** 공간 멤버십. 나가면 행을 지우지 않고 left_at 을 채웁니다(기록 보존, 재합류 가능). */
export const spaceMembers = pgTable(
  "space_members",
  {
    spaceId: uuid("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").$type<"owner" | "member">().notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    leftAt: timestamp("left_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.spaceId, t.userId] }),
    index("space_members_user_active_idx").on(t.userId).where(sql`${t.leftAt} IS NULL`),
  ],
);

export const spaceInvites = pgTable(
  "space_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    spaceId: uuid("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("space_invites_space_idx").on(t.spaceId)],
);

// ── 앱 ──────────────────────────────────────────────────

/** 공간에 속한 앱. (id, space_id) 를 묶어 아래 데이터 테이블이 다른 공간의 앱을 가리킬 수 없게 합니다. */
export const apps = pgTable(
  "apps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    spaceId: uuid("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => users.id),
    templateId: text("template_id"),
    engine: text("engine").$type<EngineId>().notNull(),
    title: text("title").notNull(),
    config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
    /** 퀴즈 정답처럼 만든 사람·편집자만 보는 설정 */
    privateConfig: jsonb("private_config").$type<Record<string, unknown>>().notNull().default({}),
    /** 수정할 때마다 1씩 올라갑니다(동시 편집 덮어쓰기 방지). */
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [unique("apps_id_space").on(t.id, t.spaceId), index("apps_space_idx").on(t.spaceId)],
);

/** 앱 편집자. 만든 사람이 같은 공간 멤버 중에서 지정합니다. */
export const appEditors = pgTable(
  "app_editors",
  {
    appId: uuid("app_id")
      .notNull()
      .references(() => apps.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.appId, t.userId] })],
);

/**
 * 공유 링크 설정(앱마다 하나).
 * token 은 배포자가 언제든 다시 복사할 수 있어야 해서 원문으로 저장합니다(공개 공유용 링크).
 * 재발급하면 generation 이 올라가 이전 링크와 이전 참여자 토큰이 모두 무효가 됩니다.
 */
export const appLinks = pgTable("app_links", {
  appId: uuid("app_id")
    .primaryKey()
    .references(() => apps.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  generation: integer("generation").notNull().default(1),
  enabled: boolean("enabled").notNull().default(false),
  visibility: text("visibility").$type<LinkVisibility>().notNull().default("group"),
  nicknameMode: text("nickname_mode").$type<NicknameMode>().notNull(),
  level: text("level").$type<LinkLevel>().notNull().default("view"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  /** 신고가 쌓여 닫힌 시각(운영자가 확인하기 전까지 열 수 없음, 결정 2026-12-07). */
  blockedAt: timestamp("blocked_at", { withTimezone: true }),
  /** 운영자가 마지막으로 확인한 시각. 이 뒤의 신고만 자동 닫기에 셉니다. */
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
});

/**
 * 공개 링크 앱 신고(Apple 1.2). 신고한 사람은 링크 참여자·로그인 사용자·익명 중 하나이고,
 * 서로 다른 신고자(익명 제외)가 정해진 수를 넘으면 링크를 닫습니다. IP 는 저장하지 않습니다.
 */
export const appReports = pgTable(
  "app_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    appId: uuid("app_id")
      .notNull()
      .references(() => apps.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    detail: text("detail"),
    reporterKind: text("reporter_kind").$type<"participant" | "user" | "anon">().notNull(),
    /** 참여자 id 또는 사용자 id. 익명은 null */
    reporterId: text("reporter_id"),
    createdAt: createdAt(),
  },
  (t) => [index("app_reports_app_idx").on(t.appId, t.createdAt)],
);

/**
 * 짧게 쓰고 버리는 1회용 표(4-1 실시간 연결, 4-2 앱 로그인 복귀). 원문은 돌려주기만 하고 해시만 저장하며,
 * 쓰는 순간 지웁니다(DELETE … RETURNING). 만료된 행은 새 표를 낼 때 함께 치웁니다.
 */
export const tickets = pgTable(
  "tickets",
  {
    /** 표 원문의 해시 */
    id: text("id").primaryKey(),
    purpose: text("purpose").$type<"live" | "login">().notNull(),
    appId: uuid("app_id").references(() => apps.id, { onDelete: "cascade" }),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("tickets_expires_idx").on(t.expiresAt)],
);

/** 링크로 참여한 비회원. 비밀 토큰은 해시만 저장합니다. */
export const linkParticipants = pgTable(
  "link_participants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    appId: uuid("app_id")
      .notNull()
      .references(() => apps.id, { onDelete: "cascade" }),
    generation: integer("generation").notNull(),
    secretHash: text("secret_hash").notNull().unique(),
    nickname: text("nickname"),
    /** 닉네임이 없을 때 '익명 N' 의 N */
    seq: integer("seq").notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique("link_participants_app_seq").on(t.appId, t.seq)],
);

/**
 * storage.get/set. owner_kind=app 은 앱 공용(owner_id ''), user/participant 는 사람마다.
 * local_user/local_participant 는 HTML 앱의 localStorage 대체품(사람마다 키 하나).
 * solved_user/solved_participant 는 HTML 앱 비밀 정답을 맞힌 기록(키마다 한 줄, 값 true). 잠긴 내용 "or" 조건에 씁니다.
 * draw 는 HTML 앱 뽑기·마니또 결과(키마다 한 줄, owner_id 빈 값). 한 번 뽑으면 고정.
 */
export const appKv = pgTable(
  "app_kv",
  {
    appId: uuid("app_id").notNull(),
    spaceId: uuid("space_id").notNull(),
    ownerKind: text("owner_kind")
      .$type<
        | "app"
        | "user"
        | "participant"
        | "local_user"
        | "local_participant"
        | "solved_user"
        | "solved_participant"
        | "draw"
      >()
      .notNull(),
    ownerId: text("owner_id").notNull(),
    key: text("key").notNull(),
    value: jsonb("value").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.appId, t.ownerKind, t.ownerId, t.key] }),
    foreignKey({
      name: "app_kv_app_space_fk",
      columns: [t.appId, t.spaceId],
      foreignColumns: [apps.id, apps.spaceId],
    }).onDelete("cascade"),
  ],
);

/** collection.add/list/update/remove. 작성자는 멤버나 링크 참여자 중 정확히 하나입니다. */
export const appRecords = pgTable(
  "app_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    appId: uuid("app_id").notNull(),
    spaceId: uuid("space_id").notNull(),
    collection: text("collection").notNull(),
    authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
    authorParticipantId: uuid("author_participant_id").references(() => linkParticipants.id, {
      onDelete: "set null",
    }),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    foreignKey({
      name: "app_records_app_space_fk",
      columns: [t.appId, t.spaceId],
      foreignColumns: [apps.id, apps.spaceId],
    }).onDelete("cascade"),
    check(
      "app_records_one_author",
      sql`num_nonnulls(${t.authorUserId}, ${t.authorParticipantId}) <= 1`,
    ),
    index("app_records_list_idx").on(t.appId, t.collection, t.updatedAt, t.id),
  ],
);

/** bytea ↔ Uint8Array (Node·Workers 공용) */
const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => "bytea",
  toDriver: (v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength),
  fromDriver: (v) => new Uint8Array(v),
});

/**
 * 사용자가 올린 HTML(2단계). 비밀 블록을 떼어 낸 HTML 을 gzip 으로 저장합니다.
 * 앱마다 최근 HTML_VERSIONS_KEPT 개만 남기고, (app_id, space_id) 로 다른 공간의 앱을 가리킬 수 없게 합니다.
 */
export const appHtmlVersions = pgTable(
  "app_html_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    appId: uuid("app_id").notNull(),
    spaceId: uuid("space_id").notNull(),
    html: bytea("html").notNull(),
    /** 압축 전 UTF-8 바이트 수 */
    size: integer("size").notNull(),
    /** 저장된(압축한) 바이트 수. 공간 총량 계산에 씁니다. */
    storedSize: integer("stored_size").notNull(),
    sha256: text("sha256").notNull(),
    /** 이 버전을 올릴 때 떼어 낸 비밀(없었으면 null). 되돌릴 때 함께 되돌립니다. */
    secrets: jsonb("secrets").$type<Record<string, unknown>>(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "app_html_versions_app_space_fk",
      columns: [t.appId, t.spaceId],
      foreignColumns: [apps.id, apps.spaceId],
    }).onDelete("cascade"),
    index("app_html_versions_app_idx").on(t.appId, t.createdAt),
    index("app_html_versions_space_idx").on(t.spaceId),
  ],
);

// ── 알림(4-3, 설계 stage4 3장) ─────────────────────────────

/**
 * 알림 받을 기기. FCM 토큰은 해시(id, 같은 기기 찾기)와 암호문(보낼 때만 풂)으로만 둡니다.
 * 등록한 로그인 세션에 묶여, 로그아웃·만료된 세션의 기기에는 보내지 않습니다.
 */
export const pushDevices = pgTable(
  "push_devices",
  {
    /** FCM 토큰의 해시 */
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    platform: text("platform").$type<"android" | "ios">().notNull(),
    tokenEnc: text("token_enc").notNull(),
    createdAt: createdAt(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("push_devices_user_idx").on(t.userId)],
);

/** 알림 끄기(공간별·앱별). 행이 있으면 끈 것 */
export const pushMutes = pgTable(
  "push_mutes",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"space" | "app">().notNull(),
    targetId: uuid("target_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kind, t.targetId] })],
);

/** 같은 앱의 새 기록 알림은 사람마다 10분에 한 번(마지막으로 보낸 시각) */
export const pushSent = pgTable(
  "push_sent",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    appId: uuid("app_id")
      .notNull()
      .references(() => apps.id, { onDelete: "cascade" }),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.appId] })],
);

/**
 * 사용 기록(설계 docs/usage-logging-design.md 3장). 이름·속성은 @ourkit/schema 의 TrackedEvent 목록으로만 받습니다.
 * 기록 내용·코드·이름·IP·User-Agent 는 남기지 않습니다. 90일 지난 것은 새 기록을 넣을 때 조금씩 지웁니다.
 * 탈퇴하면 그 사람 기록을 지웁니다. 남기기만 하는 표라 users 에 외래 키를 걸지 않습니다.
 */
export const events = pgTable(
  "events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull(),
    name: text("name").notNull(),
    props: jsonb("props").$type<Record<string, unknown>>().notNull(),
    userId: uuid("user_id"),
    visitId: text("visit_id").notNull(),
    platform: text("platform").$type<"web" | "android" | "ios">().notNull(),
    appVer: text("app_ver").notNull(),
    spaceKind: text("space_kind").$type<SpaceKind>(),
    template: text("template"),
  },
  (t) => [
    index("events_at_idx").on(t.at),
    index("events_name_at_idx").on(t.name, t.at),
    index("events_user_idx").on(t.userId),
  ],
);

/**
 * Ourkit에 오류 알리기(설계 docs/usage-logging-design.md 12장). 사용자가 직접 보낼 때만 오류 내용과 그때의 코드를
 * 받습니다. 운영자가 보고 고치면 fixed_at 을 채우고, 다음 방문 때 "보내 주신 오류를 고쳤어요"를 보여 준 뒤 seen_at 을
 * 채웁니다. 90일 지난 것은 새로 받을 때 지우고, 탈퇴하면 그 사람 것을 지웁니다.
 */
export const errorReports = pgTable(
  "error_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    spaceId: uuid("space_id").references(() => spaces.id, { onDelete: "set null" }),
    appId: uuid("app_id").references(() => apps.id, { onDelete: "set null" }),
    where: text("where").$type<ErrorReportWhere>().notNull(),
    /** ask 에서 고른 종류, 보낸 단계, 보낸 뒤 덧붙인 한 줄 */
    category: text("category").$type<ErrorReportCategory>(),
    step: text("step").$type<ErrorReportStep>(),
    comment: text("comment"),
    issues: jsonb("issues").$type<string[]>().notNull(),
    errors: jsonb("errors").$type<{ kind: string; message: string }[]>().notNull(),
    uploadCode: text("upload_code"),
    idea: text("idea"),
    /** ask 는 코드를 넣기 전에도 보낼 수 있어서 없을 수 있음 */
    html: text("html"),
    platform: text("platform").$type<"web" | "android" | "ios">().notNull(),
    appVer: text("app_ver").notNull(),
    createdAt: createdAt(),
    fixedAt: timestamp("fixed_at", { withTimezone: true }),
    fixNote: text("fix_note"),
    seenAt: timestamp("seen_at", { withTimezone: true }),
  },
  (t) => [
    index("error_reports_user_idx").on(t.userId, t.createdAt),
    index("error_reports_created_idx").on(t.createdAt),
  ],
);

/** 의견 보내기·템플릿 요청(4+1). 1년 보관, 탈퇴하면 지움. 운영자가 답하면 다음 방문 때 한 번 보여 줌. */
export const feedback = pgTable(
  "feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<FeedbackKind>().notNull(),
    text: text("text").notNull(),
    spaceKind: text("space_kind").$type<SpaceKind>(),
    from: text("from"),
    /** kind 가 fix 일 때 고쳐 달라는 기본 템플릿 id */
    templateId: text("template_id"),
    platform: text("platform").$type<"web" | "android" | "ios">().notNull(),
    appVer: text("app_ver").notNull(),
    createdAt: createdAt(),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    reply: text("reply"),
    seenAt: timestamp("seen_at", { withTimezone: true }),
  },
  (t) => [
    index("feedback_user_idx").on(t.userId, t.createdAt),
    index("feedback_created_idx").on(t.createdAt),
    index("feedback_template_idx").on(t.templateId, t.createdAt),
  ],
);

/** 스토어에 올린 앱의 보이는 정보(신청할 때 적음) */
export interface StoreMeta {
  name: string;
  description: string;
  emoji: string;
  category: TemplateCategory;
  nick: string;
  /** 카드 색·이모지(원본 앱의 테마에 고른 이모지를 넣은 것) */
  theme: AppTheme;
}

/**
 * 스토어 2단계: 사용자가 올린 HTML 앱(설계 docs/store-stage2-design.md).
 * 게시 중인 사본(html, 메타)과 검수 중인 새 버전(pending_*)을 한 행에 둡니다.
 * 원본 앱과는 독립된 사본이라 원본을 고치거나 지워도 바뀌지 않습니다.
 */
export const storeItems = pgTable(
  "store_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** 원본 앱(새 버전을 올릴 곳). 원본을 아주 지우면 null */
    sourceAppId: uuid("source_app_id").references(() => apps.id, { onDelete: "set null" }),
    status: text("status").$type<StoreItemStatus>().notNull(),
    /** 게시 중인 정보. 첫 검수 중에는 신청한 정보 */
    name: text("name").notNull(),
    description: text("description").notNull(),
    emoji: text("emoji").notNull(),
    category: text("category").$type<TemplateCategory>().notNull(),
    nick: text("nick").notNull(),
    theme: jsonb("theme").$type<AppTheme>().notNull(),
    /** 게시 중인 HTML(gzip). 한 번도 승인되지 않았으면 null */
    html: bytea("html"),
    size: integer("size"),
    sha256: text("sha256"),
    /** 승인할 때마다 1씩 올라감(썸네일 주소에 씀) */
    version: integer("version").notNull().default(0),
    /** 검수 중인 버전. 없으면 null */
    pendingHtml: bytea("pending_html"),
    pendingSize: integer("pending_size"),
    pendingSha256: text("pending_sha256"),
    pendingMeta: jsonb("pending_meta").$type<StoreMeta>(),
    pendingAt: timestamp("pending_at", { withTimezone: true }),
    /** 썸네일 저장 키(PhotoStore). 없으면 이모지 카드 */
    thumbKey: text("thumb_key"),
    /** 마지막 검수 결과(홈에서 한 번 보여 줌) */
    result: text("result").$type<"approved" | "rejected" | "removed">(),
    resultReason: text("result_reason"),
    resultAt: timestamp("result_at", { withTimezone: true }),
    resultSeenAt: timestamp("result_seen_at", { withTimezone: true }),
    /** 운영자가 신고를 마지막으로 확인한 때. 그 뒤 신고만 셉니다. */
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: createdAt(),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("store_items_creator_idx").on(t.creatorId),
    index("store_items_status_idx").on(t.status),
    index("store_items_source_idx").on(t.sourceAppId),
  ],
);

/** 스토어 앱 신고. 로그인한 사람만 숨기기 수에 셉니다(익명은 남기기만). */
export const storeReports = pgTable(
  "store_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => storeItems.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    detail: text("detail"),
    reporterKind: text("reporter_kind").$type<"user" | "anon">().notNull(),
    /** 사용자 id. 익명은 null */
    reporterId: text("reporter_id"),
    createdAt: createdAt(),
  },
  (t) => [index("store_reports_item_idx").on(t.itemId, t.createdAt)],
);

/*
 * 장애 감지(docs/incident-pipeline-design.md 5·6·8장). 사용자 id·기록 내용·IP 는 두지 않습니다.
 * 오래된 것은 하루 한 번 정리합니다(services/incidents.ts 의 purgeObservability).
 */

/** 배포 버전 ↔ 커밋(8.1). Worker 가 처음 보는 버전으로 요청을 받으면 한 줄 남깁니다. */
export const deploys = pgTable(
  "deploys",
  {
    versionId: text("version_id").primaryKey(),
    /** git 짧은 sha(끝에 -dirty 가 붙을 수 있음). 손으로 배포해 태그가 없으면 unknown */
    sha: text("sha").notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("deploys_first_seen_idx").on(t.firstSeenAt)],
);

/** 처리되지 않은 오류 묶음(5장). 지문 = 종류 + 정규화한 메시지 + 라우트 틀 + 맨 위 함수 */
export const errorGroups = pgTable(
  "error_groups",
  {
    fingerprint: text("fingerprint").primaryKey(),
    where: text("where").$type<"api" | "cron" | "live">().notNull(),
    name: text("name").notNull(),
    /** 따옴표 안·숫자·id 를 지운 메시지(사용자 글이 남지 않게) */
    message: text("message").notNull(),
    route: text("route"),
    frame: text("frame"),
    count: integer("count").notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull(),
    firstRelease: text("first_release").notNull(),
    lastRelease: text("last_release").notNull(),
  },
  (t) => [
    index("error_groups_first_seen_idx").on(t.firstSeenAt),
    index("error_groups_last_seen_idx").on(t.lastSeenAt),
  ],
);

/** 분 단위 요청 지표(/v1). isolate 마다 모았다가 분이 바뀌면 더해 씁니다. */
export const requestStats = pgTable(
  "request_stats",
  {
    minute: timestamp("minute", { withTimezone: true }).notNull(),
    route: text("route").notNull(),
    release: text("release").notNull(),
    total: integer("total").notNull(),
    s4xx: integer("s4xx").notNull(),
    s5xx: integer("s5xx").notNull(),
    s429: integer("s429").notNull(),
    /** 1.5초 넘게 걸린 요청 수 */
    slow: integer("slow").notNull(),
    msSum: bigint("ms_sum", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.minute, t.route, t.release] })],
);

/** 장애(6.2). 같은 key 는 열려 있는 동안 하나만. 2단계에서 일감(GitHub Issue)과 알림을 붙입니다. */
export const incidents = pgTable(
  "incidents",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    key: text("key").notNull(),
    rule: text("rule").notNull(),
    severity: text("severity").$type<"medium" | "high" | "critical">().notNull(),
    status: text("status").$type<"open" | "resolved">().notNull(),
    title: text("title").notNull(),
    detail: jsonb("detail").$type<Record<string, unknown>>().notNull(),
    firstAt: timestamp("first_at", { withTimezone: true }).notNull(),
    lastAt: timestamp("last_at", { withTimezone: true }).notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    /** 판정 작업에서 조건이 맞은 횟수 */
    hits: integer("hits").notNull(),
    /** 다시 열린 횟수(해결 뒤 7일 안에 또 남) */
    reopened: integer("reopened").notNull().default(0),
    /** 일감 번호·알림 보낸 때(2단계). 비어 있으면 기록만(shadow) */
    issueNumber: integer("issue_number"),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("incidents_open_key_idx").on(t.key).where(sql`${t.status} = 'open'`),
    index("incidents_key_idx").on(t.key, t.resolvedAt),
    index("incidents_first_at_idx").on(t.firstAt),
  ],
);

/** 장애 판정을 마지막으로 돌린 때(6.4). isolate 여럿이 같은 5분에 겹쳐 돌지 않도록 한 줄을 조건부로 고칩니다. */
export const observeRuns = pgTable("observe_runs", {
  job: text("job").primaryKey(),
  at: timestamp("at", { withTimezone: true }).notNull(),
});
