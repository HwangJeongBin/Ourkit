import {
  APP_CONFIG_MAX_BYTES,
  type AppRole,
  AppTheme,
  type CreateAppInput,
  type CreateAppInput as CreateAppInputSchema,
  ENGINES,
  ENGINE_CONFIG,
  type EngineId,
  HTML_MEMBER_ONLY_TEMPLATES,
  type SetSurpriseInput,
  type UpdateAppInput,
  type UpdateLinkInput,
  findTemplate,
  htmlLinkShareable,
  isGroupSpace,
  linkWriteNeedsNickname,
  storeItemIdOf,
  webUrls,
} from "@ourkit/schema";
import { HTML_TEMPLATES } from "@ourkit/schema/html-templates";
import { type SQL, and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { z } from "zod";
import type { Config } from "../config";
import type { Db, DbOrTx } from "../db/client";
import {
  appEditors,
  appHtmlVersions,
  appLinks,
  apps,
  linkParticipants,
  spaceMembers,
  users,
} from "../db/schema";
import { HttpError, errors, iso, jsonBytes } from "../lib/http";
import { isUuid, randomToken } from "../lib/tokens";
import {
  type AppAccess,
  type AppRow,
  type MemberPrincipal,
  activeSurprise,
  resolveMemberAccess,
} from "./app-access";
import { EMPTY_SECRETS, insertHtmlVersion, prepareHtml } from "./html";
import { seedRecords } from "./records";
import { requireMembership } from "./spaces";
import { loadLiveForImport } from "./store";

type Access = AppAccess<MemberPrincipal>;

const onlyCreator = (a: Access, what: string) => {
  if (a.principal.appRole !== "creator")
    throw errors.forbidden(`${what}은(는) 만든 사람만 할 수 있습니다.`);
};
const onlyManager = (a: Access) => {
  if (a.principal.appRole === "member") {
    throw errors.forbidden("앱은 만든 사람과 편집자만 고칠 수 있습니다.");
  }
};

function validateConfig(
  engine: EngineId,
  config: Record<string, unknown> | undefined,
  privateConfig: Record<string, unknown> | undefined,
) {
  const spec = ENGINE_CONFIG[engine];
  const check = (schema: z.ZodTypeAny, v: unknown, label: string) => {
    if (jsonBytes(v) > APP_CONFIG_MAX_BYTES) throw errors.tooLarge(`${label}이(가) 너무 큽니다.`);
    const r = schema.safeParse(v);
    if (!r.success) {
      throw errors.badRequest(
        `${label}: ${r.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join(", ")}`,
      );
    }
    return r.data as Record<string, unknown>;
  };
  const out: { config?: Record<string, unknown>; privateConfig?: Record<string, unknown> } = {};
  if (config !== undefined) out.config = check(spec.config, config, "config");
  if (privateConfig !== undefined) {
    if (!spec.privateConfig) {
      if (Object.keys(privateConfig).length > 0) {
        throw errors.badRequest("이 엔진은 privateConfig 를 쓰지 않습니다.");
      }
      out.privateConfig = {};
    } else {
      out.privateConfig = check(spec.privateConfig, privateConfig, "privateConfig");
    }
  }
  return out;
}

/** 퀴즈: 정답 수가 문제 수와 같아야 하고, 정답 번호가 선택지 안에 있어야 합니다. */
function checkQuizConsistency(engine: EngineId, config: unknown, privateConfig: unknown) {
  if (engine !== "quiz") return;
  const qs = (config as { questions?: { choices: unknown[] }[] }).questions ?? [];
  const ans = (privateConfig as { answers?: number[] }).answers;
  if (!ans) throw errors.badRequest("퀴즈는 privateConfig.answers(정답)가 필요합니다.");
  if (ans.length !== qs.length) throw errors.badRequest("정답 수가 문제 수와 다릅니다.");
  ans.forEach((a, i) => {
    if (a >= (qs[i]?.choices.length ?? 0))
      throw errors.badRequest(`${i + 1}번 정답이 선택지 밖입니다.`);
  });
}

/** 깜짝 숨김 주인공에게 목록에서 보이는 제목(진짜 제목·템플릿은 가림) */
export const SURPRISE_TITLE = "깜짝 선물";

function toSummary(
  app: AppRow,
  myRole: AppRole,
  linkEnabled: boolean,
  viewerId: string,
  now: Date,
) {
  const s = activeSurprise(app, now);
  const forMe = s?.userId === viewerId;
  return {
    id: app.id,
    spaceId: app.spaceId,
    engine: app.engine,
    templateId: forMe ? null : app.templateId,
    title: forMe ? SURPRISE_TITLE : app.title,
    creatorId: app.creatorId,
    myRole,
    linkEnabled,
    version: app.version,
    createdAt: iso(app.createdAt),
    updatedAt: iso(app.updatedAt),
    surprise: s ? { userId: s.userId, revealAt: iso(s.revealAt), forMe } : null,
    // 깜짝 주인공에게는 이모지도 가림(무슨 앱인지 드러남)
    theme: forMe ? null : themeOf(app.config),
  };
}

/** 설정에 든 테마(형식이 틀리거나 없으면 null) */
function themeOf(config: unknown) {
  const r = AppTheme.safeParse((config as { theme?: unknown } | null)?.theme);
  return r.success ? r.data : null;
}

async function linkEnabled(db: DbOrTx, appId: string) {
  const [l] = await db
    .select({ enabled: appLinks.enabled })
    .from(appLinks)
    .where(eq(appLinks.appId, appId))
    .limit(1);
  return l?.enabled ?? false;
}

function toDetail(a: Access, enabled: boolean, now: Date) {
  const manager = a.principal.appRole !== "member";
  return {
    ...toSummary(a.app, a.principal.appRole, enabled, a.principal.userId, now),
    config: a.app.config,
    // 퀴즈 정답 등은 만든 사람·편집자에게만
    privateConfig: manager ? a.app.privateConfig : null,
  };
}

export async function listApps(db: Db, spaceId: string, userId: string, config: Config, now: Date) {
  await requireMembership(db, spaceId, userId);
  const counts = db
    .select({ appId: linkParticipants.appId, n: sql<number>`count(*)::int`.as("n") })
    .from(linkParticipants)
    .groupBy(linkParticipants.appId)
    .as("participant_counts");
  const rows = await db
    .select({ app: apps, editor: appEditors.userId, link: appLinks, participants: counts.n })
    .from(apps)
    .leftJoin(appEditors, and(eq(appEditors.appId, apps.id), eq(appEditors.userId, userId)))
    .leftJoin(appLinks, eq(appLinks.appId, apps.id))
    .leftJoin(counts, eq(counts.appId, apps.id))
    .where(and(eq(apps.spaceId, spaceId), isNull(apps.deletedAt)))
    .orderBy(desc(apps.createdAt), asc(apps.id));
  return rows.map((r) => {
    const s = toSummary(
      r.app,
      r.app.creatorId === userId ? "creator" : r.editor ? "editor" : "member",
      r.link?.enabled ?? false,
      userId,
      now,
    );
    // 링크 주소는 멤버 누구나 볼 수 있음(getLinkSettings 와 같음). 깜짝 주인공에게는 가림.
    const open = r.link?.enabled && !r.link.blockedAt && !s.surprise?.forMe;
    return {
      ...s,
      linkUrl: open && r.link ? webUrls.link(config.webOrigin, r.link.token) : null,
      participantCount: r.participants ?? 0,
    };
  });
}

/**
 * 공개 공간에서 만들 수 있는 앱인지(설계: docs/space-kinds-design.md 3장).
 * 링크로 누구나 쓰는 곳이라 멤버 전용 템플릿은 안 됩니다. 직접 만든 HTML 은 별도 실행 주소(4-4)에서 돌아서 됩니다.
 */
function assertPublicSpaceApp(engine: EngineId, templateId: string | undefined) {
  if (engine !== "html" || templateId === undefined) return;
  if (HTML_MEMBER_ONLY_TEMPLATES.includes(templateId)) {
    throw new HttpError(403, "public_space", "이 템플릿은 함께 쓰는 공간에서만 쓸 수 있어요.");
  }
}

export async function createApp(
  db: Db,
  spaceId: string,
  userId: string,
  input: z.output<typeof CreateAppInputSchema>,
  now: Date,
) {
  const { space } = await requireMembership(db, spaceId, userId);
  // 스토어에서 가져온 사용자 앱(u-…): 게시 중인 코드 사본으로 만들고, 기록은 직접 만든 앱(source user)처럼 둡니다.
  const storeId = input.templateId === undefined ? null : storeItemIdOf(input.templateId);
  const stored = storeId ? await loadLiveForImport(db, storeId) : null;
  if (storeId && (!stored || input.engine !== "html")) {
    throw new HttpError(
      404,
      "store_gone",
      "스토어에서 내려간 앱이에요. 스토어를 새로 불러와 주세요.",
    );
  }
  if (
    !stored &&
    input.templateId !== undefined &&
    findTemplate(input.templateId)?.engine !== input.engine
  ) {
    throw errors.badRequest("없는 템플릿이거나 엔진이 다릅니다.");
  }
  const publicSpace = !isGroupSpace(space.kind);
  if (publicSpace) assertPublicSpaceApp(input.engine, input.templateId);
  // HTML 앱: 기본 템플릿이면 서버에 있는 코드를 쓰고(클라이언트가 보낸 코드는 받지 않음),
  // 직접 만든 앱이면 html 이 꼭 있어야 합니다. 다른 엔진은 html 을 받지 않습니다.
  const fromTemplate = input.engine === "html" && input.templateId !== undefined;
  const wantsHtml = input.engine === "html" && !fromTemplate;
  if (wantsHtml !== (input.html !== undefined)) {
    throw errors.badRequest(
      fromTemplate
        ? "기본 템플릿 앱은 html 을 보내지 않습니다."
        : "html 은 HTML 앱에만, HTML 앱에는 꼭 넣어 주세요.",
    );
  }
  const source = stored
    ? stored.html
    : fromTemplate
      ? HTML_TEMPLATES[input.templateId ?? ""]
      : input.html;
  if (input.engine === "html" && source === undefined) {
    throw errors.badRequest("템플릿 코드를 찾을 수 없습니다.");
  }
  // 비밀은 HTML 의 비밀 블록으로만 받고, 설정은 서버가 채웁니다(사용자는 테마만).
  const html = source === undefined ? null : await prepareHtml(source);
  if (html && (input.privateConfig !== undefined || input.seed !== undefined)) {
    throw errors.badRequest("HTML 앱은 privateConfig·seed 를 쓰지 않습니다.");
  }
  const versionId = html ? crypto.randomUUID() : null;
  const v = html
    ? validateConfig(
        "html",
        {
          // 테마를 안 보내면 기본 템플릿의 테마(링크 미리보기 이모지·색)
          theme:
            input.config.theme ??
            (stored
              ? stored.theme
              : fromTemplate
                ? findTemplate(input.templateId ?? "")?.config.theme
                : undefined),
          versionId,
          source: input.templateId && !stored ? `template:${input.templateId}` : "user",
          usesLocalStorage: html.usesLocalStorage,
        },
        html.secrets ?? EMPTY_SECRETS,
      )
    : validateConfig(input.engine, input.config, input.privateConfig ?? {});
  checkQuizConsistency(input.engine, v.config, v.privateConfig);
  const app = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(apps)
      .values({
        spaceId,
        creatorId: userId,
        templateId: input.templateId ?? null,
        engine: input.engine,
        title: input.title,
        config: v.config ?? {},
        privateConfig: v.privateConfig ?? {},
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!row) throw new Error("앱 생성 실패");
    if (html && versionId) {
      await insertHtmlVersion(tx, { appId: row.id, spaceId }, userId, html, now, versionId);
    }
    if (input.seed) {
      const principal: MemberPrincipal = { kind: "member", userId, appRole: "creator" };
      const access = {
        appId: row.id,
        spaceId,
        engine: row.engine,
        app: row,
        principal,
        link: null,
      };
      await seedRecords(tx, access, input.seed, now);
    }
    // 공개 공간의 앱은 처음부터 링크를 켭니다(공개 범위·닉네임은 공유 화면에서 바꿈).
    if (publicSpace) {
      const manifest = ENGINES[row.engine];
      const link = {
        enabled: true,
        visibility: "group" as const,
        nicknameMode: manifest.defaultNicknameMode,
        level: "view" as const,
      };
      if (linkWriteNeedsNickname(row.engine, link)) link.nicknameMode = "required";
      await tx
        .insert(appLinks)
        .values({ appId: row.id, token: randomToken(), ...link, updatedAt: now });
    }
    return row;
  });
  return {
    ...toSummary(app, "creator", publicSpace, userId, now),
    config: app.config,
    privateConfig: app.privateConfig,
  };
}

export async function getApp(db: Db, appId: string, userId: string, now: Date) {
  const a = await resolveMemberAccess(db, appId, userId, now);
  return toDetail(a, await linkEnabled(db, a.appId), now);
}

/** 만든 사람·편집자가 수정. version 이 다르면 그사이 다른 사람이 고친 것이므로 409. */
export async function updateApp(
  db: Db,
  appId: string,
  userId: string,
  input: UpdateAppInput,
  now: Date,
) {
  const a = await resolveMemberAccess(db, appId, userId, now);
  onlyManager(a);
  // HTML 앱의 versionId·source 등은 서버만 바꿉니다. 사용자는 테마만 고칠 수 있습니다.
  const config =
    a.engine === "html" && input.config !== undefined
      ? { ...a.app.config, theme: input.config.theme ?? a.app.config.theme }
      : input.config;
  const v = validateConfig(a.engine, config, input.privateConfig);
  checkQuizConsistency(a.engine, v.config ?? a.app.config, v.privateConfig ?? a.app.privateConfig);
  const [updated] = await db
    .update(apps)
    .set({
      ...(input.title !== undefined && { title: input.title }),
      ...(v.config !== undefined && { config: v.config }),
      ...(v.privateConfig !== undefined && { privateConfig: v.privateConfig }),
      version: sql`${apps.version} + 1`,
      updatedAt: now,
    })
    .where(
      and(
        eq(apps.id, a.appId),
        eq(apps.spaceId, a.spaceId),
        eq(apps.version, input.version),
        isNull(apps.deletedAt),
      ),
    )
    .returning();
  if (!updated) {
    throw errors.conflict(
      "그사이 다른 사람이 이 앱을 고쳤어요. 새로 불러온 뒤 다시 저장해 주세요.",
    );
  }
  return toDetail({ ...a, app: updated }, await linkEnabled(db, a.appId), now);
}

export async function deleteApp(db: Db, appId: string, userId: string, now: Date) {
  const a = await resolveMemberAccess(db, appId, userId, now);
  onlyCreator(a, "앱 삭제");
  await db.transaction(async (tx) => {
    await tx
      .update(apps)
      .set({ deletedAt: now })
      .where(and(eq(apps.id, a.appId), eq(apps.spaceId, a.spaceId)));
    // 삭제된 앱의 링크는 바로 닫습니다(findOpenLink 도 앱 삭제를 확인하지만 이중으로).
    await tx
      .update(appLinks)
      .set({ enabled: false, updatedAt: now })
      .where(eq(appLinks.appId, a.appId));
    // HTML 은 크기가 커서 앱을 지우면 바로 비웁니다(공간 총량에서도 빠짐).
    await tx
      .delete(appHtmlVersions)
      .where(and(eq(appHtmlVersions.appId, a.appId), eq(appHtmlVersions.spaceId, a.spaceId)));
  });
  return { appId: a.appId, spaceId: a.spaceId };
}

// ── 편집자 ──────────────────────────────────────────────

export async function listEditors(db: Db, appId: string, userId: string, now: Date) {
  const a = await resolveMemberAccess(db, appId, userId, now);
  const rows = await db
    .select({
      userId: appEditors.userId,
      displayName: users.displayName,
      addedAt: appEditors.createdAt,
    })
    .from(appEditors)
    .innerJoin(users, eq(users.id, appEditors.userId))
    .where(eq(appEditors.appId, a.appId))
    .orderBy(asc(appEditors.createdAt), asc(appEditors.userId));
  return rows.map((r) => ({ ...r, addedAt: iso(r.addedAt) }));
}

/** 편집자 지정: 만든 사람만, 같은 공간의 현재 멤버만. */
export async function addEditor(
  db: Db,
  appId: string,
  userId: string,
  targetId: string,
  now: Date,
) {
  const a = await resolveMemberAccess(db, appId, userId, now);
  onlyCreator(a, "편집자 지정");
  if (!isUuid(targetId)) throw errors.notFound();
  if (targetId === a.app.creatorId)
    throw errors.badRequest("만든 사람은 이미 모든 권한이 있습니다.");
  const [m] = await db
    .select({ userId: spaceMembers.userId })
    .from(spaceMembers)
    .where(
      and(
        eq(spaceMembers.spaceId, a.spaceId),
        eq(spaceMembers.userId, targetId),
        isNull(spaceMembers.leftAt),
      ),
    )
    .limit(1);
  if (!m) throw errors.notFound();
  await db
    .insert(appEditors)
    .values({ appId: a.appId, userId: targetId, createdAt: now })
    .onConflictDoNothing();
}

export async function removeEditor(
  db: Db,
  appId: string,
  userId: string,
  targetId: string,
  now: Date,
) {
  const a = await resolveMemberAccess(db, appId, userId, now);
  // 편집자는 스스로 그만둘 수 있습니다.
  if (targetId !== userId) onlyCreator(a, "편집자 해제");
  if (!isUuid(targetId)) throw errors.notFound();
  await db
    .delete(appEditors)
    .where(and(eq(appEditors.appId, a.appId), eq(appEditors.userId, targetId)));
}

/**
 * 공간을 나간 멤버의 앱 권한 정리(leaveSpace 트랜잭션 안에서 호출).
 * - 그 사람의 편집자 권한을 지웁니다.
 * - 그 사람이 만든 앱의 '만든 사람'은 현재 공간 소유자에게 넘깁니다.
 */
export async function onMemberLeft(tx: DbOrTx, spaceId: string, leaverId: string, ownerId: string) {
  const spaceAppIds = tx.select({ id: apps.id }).from(apps).where(eq(apps.spaceId, spaceId));
  await tx
    .delete(appEditors)
    .where(and(eq(appEditors.userId, leaverId), inArray(appEditors.appId, spaceAppIds)));
  const moved = await tx
    .update(apps)
    .set({ creatorId: ownerId })
    .where(and(eq(apps.spaceId, spaceId), eq(apps.creatorId, leaverId)))
    .returning({ id: apps.id });
  if (moved.length > 0) {
    // 새 만든 사람이 편집자로도 들어가 있었다면 중복이므로 정리
    await tx.delete(appEditors).where(
      and(
        eq(appEditors.userId, ownerId),
        inArray(
          appEditors.appId,
          moved.map((m) => m.id),
        ),
      ),
    );
  }
}

// ── 링크 설정 ────────────────────────────────────────────

function toLinkSettings(
  engine: EngineId,
  link: typeof appLinks.$inferSelect | null,
  config: Config,
) {
  const levels = ENGINES[engine].linkLevels;
  return {
    enabled: link?.enabled ?? false,
    visibility: link?.visibility ?? "group",
    nicknameMode: link?.nicknameMode ?? ENGINES[engine].defaultNicknameMode,
    level: levels ? (link?.level ?? "view") : null,
    url: link ? webUrls.link(config.webOrigin, link.token) : null,
    token: link?.token ?? null,
    blocked: link?.blockedAt != null,
  };
}

async function findLink(db: DbOrTx, appId: string) {
  const [l] = await db.select().from(appLinks).where(eq(appLinks.appId, appId)).limit(1);
  return l ?? null;
}

/** 링크 설정 보기: 공간 멤버 누구나(링크를 복사해 공유할 수 있도록). */
export async function getLinkSettings(
  db: Db,
  appId: string,
  userId: string,
  config: Config,
  now: Date,
) {
  const a = await resolveMemberAccess(db, appId, userId, now);
  return toLinkSettings(a.engine, await findLink(db, a.appId), config);
}

/** 링크 켜기/끄기·공개 범위·닉네임·권한 단계: 만든 사람만. 바꾸면 이미 퍼진 링크에도 바로 적용됩니다. */
export async function updateLinkSettings(
  db: Db,
  appId: string,
  userId: string,
  input: UpdateLinkInput,
  config: Config,
  now: Date,
) {
  const a = await resolveMemberAccess(db, appId, userId, now);
  onlyCreator(a, "링크 설정");
  const manifest = ENGINES[a.engine];
  // 기본 템플릿 중 멤버끼리만 쓰는 것(마니또·기념일·같이 보며 하트)은 링크로 공개하지 않습니다.
  // 직접 만든 HTML 은 별도 실행 주소(4-4)에서 돌아서 링크로 공개할 수 있습니다.
  if (input.enabled && a.engine === "html" && !htmlLinkShareable(a.app.config.source)) {
    throw errors.forbidden("이 템플릿은 공간 멤버끼리만 쓸 수 있어요.");
  }
  if (input.level !== undefined && !manifest.linkLevels?.includes(input.level)) {
    throw errors.badRequest("이 앱은 링크 참여자 권한 단계를 고를 수 없습니다.");
  }
  const current = await findLink(db, a.appId);
  // 신고로 닫힌 링크는 운영자가 확인하기 전까지 다시 켤 수 없습니다(결정 2026-12-07).
  if (input.enabled && current?.blockedAt) {
    throw errors.forbidden("신고가 있어 링크를 잠시 닫았어요. 확인이 끝나면 다시 켤 수 있어요.");
  }
  const next = {
    enabled: input.enabled ?? current?.enabled ?? false,
    visibility: input.visibility ?? current?.visibility ?? "group",
    nicknameMode: input.nicknameMode ?? current?.nicknameMode ?? manifest.defaultNicknameMode,
    level: input.level ?? current?.level ?? "view",
  };
  // 체크하기 이상이면 누가 체크했는지 보여야 하므로 닉네임 필수로 맞춥니다.
  if (linkWriteNeedsNickname(a.engine, next)) next.nicknameMode = "required";

  const [saved] = await db
    .insert(appLinks)
    .values({ appId: a.appId, token: randomToken(), ...next, updatedAt: now })
    .onConflictDoUpdate({ target: appLinks.appId, set: { ...next, updatedAt: now } })
    .returning();
  return toLinkSettings(a.engine, saved ?? null, config);
}

/** 링크 재발급: 이전 링크와 이전 참여자 토큰을 모두 끊습니다(기록은 남음). 만든 사람만. */
export async function rotateLink(db: Db, appId: string, userId: string, config: Config, now: Date) {
  const a = await resolveMemberAccess(db, appId, userId, now);
  onlyCreator(a, "링크 재발급");
  const [saved] = await db
    .update(appLinks)
    .set({ token: randomToken(), generation: sql`${appLinks.generation} + 1`, updatedAt: now })
    .where(eq(appLinks.appId, a.appId))
    .returning();
  if (!saved) throw errors.badRequest("아직 링크를 만든 적이 없습니다.");
  return toLinkSettings(a.engine, saved, config);
}

export type { CreateAppInput };

/** 깜짝 숨김은 1년 안의 시각까지만 */
const SURPRISE_MAX_MS = 366 * 24 * 60 * 60 * 1000;

/**
 * 깜짝 숨김 정하기·풀기(설계 4장 ⑨). 만든 사람·편집자만, HTML 앱만.
 * 주인공은 지금 공간 멤버이고 만든 사람·나 자신은 안 됨(스스로 잠기거나 만든 사람이 못 열게 되지 않게).
 * 다른 설정과 겹쳐 쓰지 않도록 config.surprise 만 바꿉니다.
 */
export async function setSurprise(
  db: Db,
  appId: string,
  userId: string,
  input: SetSurpriseInput | null,
  now: Date,
) {
  const a = await resolveMemberAccess(db, appId, userId, now);
  onlyManager(a);
  if (a.engine !== "html") throw errors.badRequest("깜짝 숨김은 HTML 앱에서만 쓸 수 있어요.");
  let next: SQL;
  if (input) {
    const at = new Date(input.revealAt);
    if (at.getTime() <= now.getTime() || at.getTime() - now.getTime() > SURPRISE_MAX_MS) {
      throw errors.badRequest("공개 시각은 지금부터 1년 안으로 정해 주세요.");
    }
    if (input.userId === userId || input.userId === a.app.creatorId) {
      throw errors.badRequest("나 자신이나 앱을 만든 사람은 주인공으로 정할 수 없어요.");
    }
    const [m] = await db
      .select({ userId: spaceMembers.userId })
      .from(spaceMembers)
      .where(
        and(
          eq(spaceMembers.spaceId, a.spaceId),
          eq(spaceMembers.userId, input.userId),
          isNull(spaceMembers.leftAt),
        ),
      )
      .limit(1);
    if (!m) throw errors.badRequest("주인공은 이 공간의 멤버여야 해요.");
    const value = { userId: input.userId, revealAt: at.toISOString() };
    next = sql`jsonb_set(${apps.config}, '{surprise}', ${JSON.stringify(value)}::jsonb)`;
  } else {
    next = sql`${apps.config} - 'surprise'`;
  }
  const [updated] = await db
    .update(apps)
    .set({ config: next, version: sql`${apps.version} + 1`, updatedAt: now })
    .where(and(eq(apps.id, a.appId), eq(apps.spaceId, a.spaceId), isNull(apps.deletedAt)))
    .returning();
  if (!updated) throw errors.notFound();
  return toDetail({ ...a, app: updated }, await linkEnabled(db, a.appId), now);
}
