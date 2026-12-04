import {
  APP_RECORDS_MAX,
  APP_SEED_MAX,
  type CollectionAccess,
  type CollectionManifest,
  ENGINES,
  KV_KEYS_MAX,
  KV_VALUE_MAX_BYTES,
  type KvScope,
  QuizPrivateConfig,
  RECORDS_PAGE_MAX,
  RECORD_INPUT,
  RECORD_MAX_BYTES,
  gradeQuiz,
  linkWriteNeedsNickname,
} from "@ourkit/schema";
import { type SQL, and, asc, count, eq, gt, isNull, or, sql } from "drizzle-orm";
import type { Db, DbOrTx } from "../db/client";
import { appKv, appRecords, apps, linkParticipants, spaceMembers, users } from "../db/schema";
import { errors, iso, jsonBytes } from "../lib/http";
import { isUuid } from "../lib/tokens";
import {
  type AppAccess,
  type MemberPrincipal,
  isManager,
  linkLevelOf,
  participantName,
} from "./app-access";

/**
 * 앱 데이터(SDK 표면: collection.* / storage.*).
 * 모든 쿼리는 AppAccess 의 appId·spaceId 를 함께 조건으로 겁니다. 경로에서 받은 recordId 만으로는
 * 절대 조회하지 않으므로, 다른 공간·다른 앱의 recordId 를 넣어도 찾을 수 없습니다(404).
 */

type RecordRow = typeof appRecords.$inferSelect;
type Data = Record<string, unknown>;

// ── 권한 ────────────────────────────────────────────────

function policyOf(
  a: AppAccess,
  collection: string,
): { m: CollectionManifest; acc: CollectionAccess } {
  const m = ENGINES[a.engine].collections[collection];
  if (!m) throw errors.notFound();
  const acc = a.principal.kind === "member" ? m.member : m.link(linkLevelOf(a.link));
  return { m, acc };
}

function isOwn(a: AppAccess, r: Pick<RecordRow, "authorUserId" | "authorParticipantId">) {
  return a.principal.kind === "member"
    ? r.authorUserId === a.principal.userId
    : r.authorParticipantId === a.principal.participantId;
}

/** 이 사람이 남의 기록까지 읽을 수 있는지 */
function readsAll(a: AppAccess, acc: CollectionAccess) {
  if (acc.read === "all") return true;
  if (acc.read === "own") return false;
  return a.link?.visibility === "public";
}

/** 읽기 범위를 SQL 조건으로. 남의 것을 못 읽으면 내 기록만. */
function readScope(a: AppAccess, acc: CollectionAccess): SQL | undefined {
  if (readsAll(a, acc)) return undefined;
  return a.principal.kind === "member"
    ? eq(appRecords.authorUserId, a.principal.userId)
    : eq(appRecords.authorParticipantId, a.principal.participantId);
}

function allowed(reach: "none" | "own" | "any", own: boolean) {
  return reach === "any" || (reach === "own" && own);
}

/** 링크 참여자 쓰기 전 확인: 닉네임이 필요한 링크인데 닉네임이 없으면 거부 */
function checkParticipantCanWrite(a: AppAccess) {
  if (a.principal.kind !== "participant" || !a.link) return;
  if (linkWriteNeedsNickname(a.engine, a.link) && !a.principal.nickname) {
    throw errors.nicknameRequired();
  }
}

// ── 엔진별 처리 ──────────────────────────────────────────

interface HookCtx {
  a: AppAccess;
  now: Date;
  actorName: () => Promise<string>;
}

interface Hooks {
  /** 입력을 검사한 뒤 저장할 data 를 만듭니다(서버가 채우는 필드 포함). */
  add?: (input: Data, ctx: HookCtx) => Promise<Data> | Data;
  patch?: (current: Data, input: Data, ctx: HookCtx) => Promise<Data> | Data;
  /** 읽는 사람에 따라 보여 줄 data 와 reveal */
  project?: (
    r: RecordRow,
    ctx: { a: AppAccess; own: boolean },
  ) => { data: Data; reveal: Data | null };
}

const HOOKS: Record<string, Hooks> = {
  "qna/answers": {
    // 지금 있는 질문에만 답할 수 있습니다(질문이 지워진 뒤 남은 답은 그대로 둠).
    add: (input, { a }) => {
      const qs = (a.app.config as { questions?: { id: string }[] }).questions ?? [];
      if (!qs.some((q) => q.id === input.questionId)) {
        throw errors.badRequest("없는 질문입니다.");
      }
      return input;
    },
  },
  "checklist/items": {
    add: (input) => ({ ...input, done: false, checkedBy: null, checkedAt: null }),
    patch: async (current, input, ctx) => {
      const next = { ...current, ...input };
      if (input.done !== undefined && input.done !== current.done) {
        next.checkedBy = input.done ? await ctx.actorName() : null;
        next.checkedAt = input.done ? iso(ctx.now) : null;
      }
      return next;
    },
  },
  "quiz/submissions": {
    // 서버 채점: 정답(private_config)은 클라이언트로 보내지 않고 여기서만 씁니다.
    add: (input, { a }) => {
      const key = QuizPrivateConfig.safeParse(a.app.privateConfig);
      if (!key.success) throw errors.conflict("퀴즈 정답이 아직 설정되지 않았습니다.");
      const answers = key.data.answers;
      const choices = input.choices as number[];
      if (choices.length !== answers.length) throw errors.badRequest("모든 문제에 답해 주세요.");
      return gradeQuiz(answers, choices);
    },
    // 남의 제출은 점수만 보입니다(고른 답을 보면 정답을 알 수 있으므로). 정답은 제출한 본인에게만 공개.
    project: (r, { a, own }) => {
      const d = r.data;
      const full = own || isManager(a.principal);
      const data = full ? d : { score: d.score, total: d.total };
      const key = QuizPrivateConfig.safeParse(a.app.privateConfig);
      const reveal = own && key.success ? { answers: key.data.answers } : null;
      return { data, reveal };
    },
  },
};

function parseInput(
  engine: string,
  collection: string,
  kind: "add" | "patch",
  body: unknown,
): Data {
  const spec = RECORD_INPUT[`${engine}/${collection}`];
  const schema = spec?.[kind];
  if (!schema) throw errors.forbidden("이 기록은 고칠 수 없습니다.");
  const r = schema.safeParse(body);
  if (!r.success) {
    throw errors.badRequest(
      r.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join(", "),
    );
  }
  return r.data as Data;
}

// ── 조회 ────────────────────────────────────────────────

const authorCols = {
  rec: appRecords,
  userName: users.displayName,
  memberLeftAt: spaceMembers.leftAt,
  memberJoined: spaceMembers.userId,
  pNickname: linkParticipants.nickname,
  pSeq: linkParticipants.seq,
};

function selectWithAuthors(db: DbOrTx) {
  return db
    .select(authorCols)
    .from(appRecords)
    .leftJoin(users, eq(users.id, appRecords.authorUserId))
    .leftJoin(
      spaceMembers,
      and(
        eq(spaceMembers.spaceId, appRecords.spaceId),
        eq(spaceMembers.userId, appRecords.authorUserId),
      ),
    )
    .leftJoin(linkParticipants, eq(linkParticipants.id, appRecords.authorParticipantId));
}

type Joined = {
  rec: RecordRow;
  userName: string | null;
  memberLeftAt: Date | null;
  memberJoined: string | null;
  pNickname: string | null;
  pSeq: number | null;
};

function toDto(a: AppAccess, j: Joined) {
  const r = j.rec;
  const own = isOwn(a, r);
  const base = {
    id: r.id,
    collection: r.collection,
    mine: own,
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
  };
  const author = r.authorUserId
    ? {
        kind: "member" as const,
        userId: r.authorUserId,
        name: j.userName ?? "",
        left: j.memberJoined === null || j.memberLeftAt !== null,
      }
    : r.authorParticipantId && j.pSeq !== null
      ? {
          kind: "participant" as const,
          userId: null,
          name: participantName({ nickname: j.pNickname, seq: j.pSeq }),
          left: false,
        }
      : { kind: "member" as const, userId: null, name: "알 수 없음", left: true };
  if (r.deletedAt) {
    return { ...base, data: {}, author, deleted: true, reveal: null };
  }
  const hook = HOOKS[`${a.engine}/${r.collection}`]?.project;
  const p = hook ? hook(r, { a, own }) : { data: r.data, reveal: null };
  return { ...base, data: p.data, author, deleted: false, reveal: p.reveal };
}

function encodeCursor(r: RecordRow) {
  return Buffer.from(`${iso(r.updatedAt)}|${r.id}`).toString("base64url");
}
function decodeCursor(c: string) {
  const [ts, id] = Buffer.from(c, "base64url").toString("utf8").split("|");
  const d = ts ? new Date(ts) : null;
  if (!d || Number.isNaN(d.getTime()) || !id || !isUuid(id))
    throw errors.badRequest("after 값이 올바르지 않습니다.");
  return { ts: d, id };
}

/**
 * 목록. after 없이 부르면 남아 있는 기록만, after(커서)를 주면 그 뒤로 바뀐 기록을 삭제 표시까지 포함해
 * 돌려줍니다(재조회 방식, 나중에 SSE 로 확장).
 */
export async function listRecords(
  db: Db,
  a: AppAccess,
  collection: string,
  q: { after?: string; limit?: number },
) {
  const { acc } = policyOf(a, collection);
  const limit = Math.min(Math.max(q.limit ?? 200, 1), RECORDS_PAGE_MAX);
  const conds: (SQL | undefined)[] = [
    eq(appRecords.appId, a.appId),
    eq(appRecords.spaceId, a.spaceId),
    eq(appRecords.collection, collection),
    readScope(a, acc),
  ];
  if (q.after) {
    const c = decodeCursor(q.after);
    conds.push(
      or(
        gt(appRecords.updatedAt, c.ts),
        and(eq(appRecords.updatedAt, c.ts), gt(appRecords.id, c.id)),
      ),
    );
  } else {
    conds.push(isNull(appRecords.deletedAt));
  }
  const rows = await selectWithAuthors(db)
    .where(and(...conds))
    .orderBy(asc(appRecords.updatedAt), asc(appRecords.id))
    .limit(limit + 1);
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    records: page.map((j) => toDto(a, j)),
    cursor: last ? encodeCursor(last.rec) : (q.after ?? null),
    hasMore,
  };
}

async function getOne(db: DbOrTx, a: AppAccess, collection: string, recordId: string) {
  if (!isUuid(recordId)) throw errors.notFound();
  const [j] = await selectWithAuthors(db)
    .where(
      and(
        eq(appRecords.id, recordId),
        eq(appRecords.appId, a.appId),
        eq(appRecords.spaceId, a.spaceId),
        eq(appRecords.collection, collection),
        isNull(appRecords.deletedAt),
      ),
    )
    .limit(1);
  if (!j) throw errors.notFound();
  return j;
}

/** 읽을 수 없는 기록이면 404(존재를 숨김), 읽을 수는 있지만 권한이 없으면 403 */
async function getVisible(db: DbOrTx, a: AppAccess, collection: string, recordId: string) {
  const { acc } = policyOf(a, collection);
  const j = await getOne(db, a, collection, recordId);
  const own = isOwn(a, j.rec);
  if (!own && !readsAll(a, acc)) throw errors.notFound();
  return { j, own, acc };
}

async function actorNameOf(db: DbOrTx, a: AppAccess) {
  if (a.principal.kind === "participant") return participantName(a.principal);
  const [u] = await db
    .select({ n: users.displayName })
    .from(users)
    .where(eq(users.id, a.principal.userId))
    .limit(1);
  return u?.n ?? "";
}

// ── 쓰기 ────────────────────────────────────────────────

export async function addRecord(
  db: Db,
  a: AppAccess,
  collection: string,
  body: unknown,
  now: Date,
) {
  const { m, acc } = policyOf(a, collection);
  if (!acc.add) throw errors.forbidden("여기에는 추가할 수 없습니다.");
  checkParticipantCanWrite(a);
  const input = parseInput(a.engine, collection, "add", body);

  return db.transaction(async (tx) => {
    // 앱 행을 잠가 개수 제한과 1인 1회를 동시 요청에서도 지킵니다.
    await tx
      .select({ id: apps.id })
      .from(apps)
      .where(and(eq(apps.id, a.appId), eq(apps.spaceId, a.spaceId)))
      .for("update");

    const [{ n } = { n: 0 }] = await tx
      .select({ n: count() })
      .from(appRecords)
      .where(
        and(
          eq(appRecords.appId, a.appId),
          eq(appRecords.spaceId, a.spaceId),
          isNull(appRecords.deletedAt),
        ),
      );
    if (n >= APP_RECORDS_MAX)
      throw errors.quota(`앱 하나에는 기록을 ${APP_RECORDS_MAX}개까지 남길 수 있습니다.`);

    const author =
      a.principal.kind === "member"
        ? { authorUserId: a.principal.userId, authorParticipantId: null }
        : { authorUserId: null, authorParticipantId: a.principal.participantId };

    if (m.onePerAuthor) {
      const [dup] = await tx
        .select({ id: appRecords.id })
        .from(appRecords)
        .where(
          and(
            eq(appRecords.appId, a.appId),
            eq(appRecords.spaceId, a.spaceId),
            eq(appRecords.collection, collection),
            isNull(appRecords.deletedAt),
            author.authorUserId
              ? eq(appRecords.authorUserId, author.authorUserId)
              : eq(appRecords.authorParticipantId, author.authorParticipantId as string),
          ),
        )
        .limit(1);
      if (dup) throw errors.conflict("이미 참여했어요. 한 사람당 한 번만 할 수 있습니다.");
    }

    const hook = HOOKS[`${a.engine}/${collection}`]?.add;
    const ctx = { a, now, actorName: () => actorNameOf(tx, a) };
    const data = hook ? await hook(input, ctx) : input;
    if (jsonBytes(data) > RECORD_MAX_BYTES) throw errors.tooLarge();

    const [row] = await tx
      .insert(appRecords)
      .values({
        appId: a.appId,
        spaceId: a.spaceId,
        collection,
        ...author,
        data,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: appRecords.id });
    if (!row) throw new Error("기록 저장 실패");
    return toDto(a, await getOne(tx, a, collection, row.id));
  });
}

/**
 * 앱을 만들 때 처음 기록(체크리스트의 처음 항목 등)을 만든 사람이 쓴 기록으로 넣습니다.
 * createApp 의 트랜잭션 안에서 부르며, 보통 추가와 같은 입력 검사·엔진 처리를 거칩니다.
 * 1인 1회 컬렉션(퀴즈 제출)은 넣을 수 없습니다.
 */
export async function seedRecords(
  tx: DbOrTx,
  a: AppAccess<MemberPrincipal>,
  seed: Record<string, unknown[]>,
  now: Date,
) {
  const total = Object.values(seed).reduce((n, list) => n + list.length, 0);
  if (total > APP_SEED_MAX) {
    throw errors.badRequest(`처음 기록은 ${APP_SEED_MAX}개까지 넣을 수 있습니다.`);
  }
  const values: (typeof appRecords.$inferInsert)[] = [];
  const ctx = { a, now, actorName: () => actorNameOf(tx, a) };
  for (const [collection, list] of Object.entries(seed)) {
    const m = ENGINES[a.engine].collections[collection];
    if (!m || m.onePerAuthor)
      throw errors.badRequest(`${collection} 에는 처음 기록을 넣을 수 없습니다.`);
    const hook = HOOKS[`${a.engine}/${collection}`]?.add;
    for (const body of list) {
      const input = parseInput(a.engine, collection, "add", body);
      const data = hook ? await hook(input, ctx) : input;
      if (jsonBytes(data) > RECORD_MAX_BYTES) throw errors.tooLarge();
      // 넣은 순서대로 보이도록 1ms 씩 차이를 둡니다(목록은 만든 시각 순).
      const at = new Date(now.getTime() + values.length);
      values.push({
        appId: a.appId,
        spaceId: a.spaceId,
        collection,
        authorUserId: a.principal.userId,
        authorParticipantId: null,
        data,
        createdAt: at,
        updatedAt: at,
      });
    }
  }
  if (values.length > 0) await tx.insert(appRecords).values(values);
}

export async function updateRecord(
  db: Db,
  a: AppAccess,
  collection: string,
  recordId: string,
  body: unknown,
  now: Date,
) {
  return db.transaction(async (tx) => {
    const { j, own, acc } = await getVisible(tx, a, collection, recordId);
    if (!allowed(acc.update, own)) throw errors.forbidden("이 기록은 고칠 수 없습니다.");
    checkParticipantCanWrite(a);
    const input = parseInput(a.engine, collection, "patch", body);
    if (!own && acc.updateOthersFields) {
      const bad = Object.keys(input).filter((k) => !acc.updateOthersFields?.includes(k));
      if (bad.length > 0) throw errors.forbidden("다른 사람이 만든 항목은 체크만 할 수 있습니다.");
    }
    const hook = HOOKS[`${a.engine}/${collection}`]?.patch;
    const ctx = { a, now, actorName: () => actorNameOf(tx, a) };
    const data = hook ? await hook(j.rec.data, input, ctx) : { ...j.rec.data, ...input };
    if (jsonBytes(data) > RECORD_MAX_BYTES) throw errors.tooLarge();
    await tx
      .update(appRecords)
      .set({ data, updatedAt: now })
      .where(
        and(
          eq(appRecords.id, j.rec.id),
          eq(appRecords.appId, a.appId),
          eq(appRecords.spaceId, a.spaceId),
        ),
      );
    return toDto(a, await getOne(tx, a, collection, j.rec.id));
  });
}

export async function deleteRecord(
  db: Db,
  a: AppAccess,
  collection: string,
  recordId: string,
  now: Date,
) {
  const { j, own, acc } = await getVisible(db, a, collection, recordId);
  // 만든 사람·편집자는 모든 기록을 지울 수 있습니다(답변 관리).
  if (!isManager(a.principal) && !allowed(acc.delete, own)) {
    throw errors.forbidden("이 기록은 지울 수 없습니다.");
  }
  if (a.principal.kind === "participant") checkParticipantCanWrite(a);
  await db
    .update(appRecords)
    .set({ deletedAt: now, updatedAt: now })
    .where(
      and(
        eq(appRecords.id, j.rec.id),
        eq(appRecords.appId, a.appId),
        eq(appRecords.spaceId, a.spaceId),
      ),
    );
}

// ── kv (storage.get / storage.set) ───────────────────────

const KEY_RE = /^[A-Za-z0-9_.-]{1,64}$/;

function kvOwner(a: AppAccess, scope: KvScope) {
  if (scope === "shared") return { ownerKind: "app" as const, ownerId: "" };
  return a.principal.kind === "member"
    ? { ownerKind: "user" as const, ownerId: a.principal.userId }
    : { ownerKind: "participant" as const, ownerId: a.principal.participantId };
}

function kvWhere(a: AppAccess, scope: KvScope, key?: string) {
  const o = kvOwner(a, scope);
  return and(
    eq(appKv.appId, a.appId),
    eq(appKv.spaceId, a.spaceId),
    eq(appKv.ownerKind, o.ownerKind),
    eq(appKv.ownerId, o.ownerId),
    key === undefined ? undefined : eq(appKv.key, key),
  );
}

/** shared: 앱을 볼 수 있는 사람은 누구나 읽기. me: 각자 자기 값만. */
export async function getKv(db: Db, a: AppAccess, scope: KvScope, key: string) {
  if (!KEY_RE.test(key)) throw errors.badRequest("키는 영문·숫자·_.- 64자 이내입니다.");
  const [row] = await db
    .select({ value: appKv.value })
    .from(appKv)
    .where(kvWhere(a, scope, key))
    .limit(1);
  return { key, value: row?.value ?? null };
}

/** shared 쓰기는 만든 사람·편집자만. me 는 각자. value 가 null 이면 지웁니다. */
export async function putKv(
  db: Db,
  a: AppAccess,
  scope: KvScope,
  key: string,
  value: unknown,
  now: Date,
) {
  if (!KEY_RE.test(key)) throw errors.badRequest("키는 영문·숫자·_.- 64자 이내입니다.");
  if (scope === "shared" && !isManager(a.principal)) {
    throw errors.forbidden("공용 값은 만든 사람과 편집자만 바꿀 수 있습니다.");
  }
  if (a.principal.kind === "participant") checkParticipantCanWrite(a);
  if (value === null || value === undefined) {
    await db.delete(appKv).where(kvWhere(a, scope, key));
    return { key, value: null };
  }
  if (jsonBytes(value) > KV_VALUE_MAX_BYTES) throw errors.tooLarge();
  return db.transaction(async (tx) => {
    await tx
      .select({ id: apps.id })
      .from(apps)
      .where(and(eq(apps.id, a.appId), eq(apps.spaceId, a.spaceId)))
      .for("update");
    const [exists] = await tx
      .select({ k: appKv.key })
      .from(appKv)
      .where(kvWhere(a, scope, key))
      .limit(1);
    if (!exists) {
      const [{ n } = { n: 0 }] = await tx
        .select({ n: count() })
        .from(appKv)
        .where(kvWhere(a, scope));
      if (n >= KV_KEYS_MAX) throw errors.quota(`값은 ${KV_KEYS_MAX}개까지 저장할 수 있습니다.`);
    }
    const o = kvOwner(a, scope);
    await tx
      .insert(appKv)
      .values({
        appId: a.appId,
        spaceId: a.spaceId,
        ...o,
        key,
        value: sql`${JSON.stringify(value)}::jsonb`,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [appKv.appId, appKv.ownerKind, appKv.ownerId, appKv.key],
        set: { value: sql`${JSON.stringify(value)}::jsonb`, updatedAt: now },
      });
    return { key, value };
  });
}
