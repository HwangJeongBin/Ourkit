import {
  DEAL_WORD,
  DRAW_KEY,
  type DealInput,
  type DealResult,
  type ManittoResult,
  type PickInput,
  type PickResult,
} from "@ourkit/schema";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { DbOrTx } from "../db/client";
import { appKv, spaceMembers, users } from "../db/schema";
import { errors } from "../lib/http";
import type { AppAccess } from "./app-access";
import { requireHtml } from "./records";

/**
 * 공정한 뽑기·마니또(2-5, 설계 4장 ⑩). 서버가 처음 한 번 뽑아 app_kv(owner_kind=draw)에 고정하고,
 * 그 뒤로는 누가 언제 불러도 같은 결과입니다. 다시 뽑기는 만든 사람만(지우면 다음 호출이 새로 뽑음).
 * 마니또는 각자 자기 결과만 받고, 전체 짝은 어떤 응답에도 나가지 않습니다.
 */

type Stored =
  | { kind: "manitto"; pairs: Record<string, string> }
  | { kind: "pick"; candidates: string[]; count: number; result: string[] }
  | { kind: "deal"; cards: Record<string, string> };

/** 치우치지 않는 0 이상 n 미만 정수(Node·Workers 모두 Web Crypto) */
function randomInt(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    const v = buf[0] as number;
    if (v < limit) return v % n;
  }
}

/** Fisher–Yates */
export function shuffle<T>(xs: readonly T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}

/** 섞은 순서대로 한 바퀴(A→B→C→A): 자기 자신이 나오지 않고, 3명 이상이면 서로 짝도 없음 */
export function manittoPairs(userIds: readonly string[]): Record<string, string> {
  const order = shuffle(userIds);
  const pairs: Record<string, string> = {};
  order.forEach((u, i) => {
    pairs[u] = order[(i + 1) % order.length] as string;
  });
  return pairs;
}

function drawKey(a: AppAccess, key: string) {
  requireHtml(a);
  if (!DRAW_KEY.test(key)) throw errors.notFound();
  return key;
}

const where = (a: AppAccess, key: string) =>
  and(
    eq(appKv.appId, a.appId),
    eq(appKv.spaceId, a.spaceId),
    eq(appKv.ownerKind, "draw"),
    eq(appKv.ownerId, ""),
    eq(appKv.key, key),
  );

async function load(db: DbOrTx, a: AppAccess, key: string): Promise<Stored | null> {
  const [row] = await db.select({ value: appKv.value }).from(appKv).where(where(a, key)).limit(1);
  return (row?.value as Stored | undefined) ?? null;
}

/** 아직 없으면 make() 결과를 넣고, 동시에 누가 먼저 넣었으면 그것을 씁니다. */
async function loadOrCreate(
  db: DbOrTx,
  a: AppAccess,
  key: string,
  now: Date,
  make: () => Promise<Stored>,
): Promise<Stored> {
  const existing = await load(db, a, key);
  if (existing) return existing;
  const value = await make();
  await db
    .insert(appKv)
    .values({
      appId: a.appId,
      spaceId: a.spaceId,
      ownerKind: "draw",
      ownerId: "",
      key,
      value,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: [appKv.appId, appKv.ownerKind, appKv.ownerId, appKv.key] });
  const saved = await load(db, a, key);
  if (!saved) throw errors.notFound();
  return saved;
}

const kindMismatch = () =>
  errors.conflict("이 이름으로 이미 다른 종류의 뽑기를 했어요. 다른 이름을 써 주세요.");

/** 마니또: 처음 부를 때 지금 공간 멤버로 짝을 정하고, 각자 내가 챙길 사람 이름만 받습니다. */
export async function drawManitto(
  db: DbOrTx,
  a: AppAccess,
  rawKey: string,
  now: Date,
): Promise<ManittoResult> {
  const key = drawKey(a, rawKey);
  if (a.principal.kind !== "member") {
    throw errors.forbidden("마니또는 공간 멤버끼리만 할 수 있어요.");
  }
  const stored = await loadOrCreate(db, a, key, now, async () => {
    const rows = await db
      .select({ userId: spaceMembers.userId })
      .from(spaceMembers)
      .where(and(eq(spaceMembers.spaceId, a.spaceId), isNull(spaceMembers.leftAt)))
      .orderBy(asc(spaceMembers.joinedAt));
    if (rows.length < 2) throw errors.badRequest("마니또는 두 명 이상일 때 할 수 있어요.");
    return { kind: "manitto", pairs: manittoPairs(rows.map((r) => r.userId)) };
  });
  if (stored.kind !== "manitto") throw kindMismatch();
  const target = Object.hasOwn(stored.pairs, a.principal.userId)
    ? stored.pairs[a.principal.userId]
    : undefined;
  // 뽑은 뒤에 들어온 사람은 결과가 없습니다(만든 사람이 다시 뽑으면 포함).
  if (!target) return { giveTo: null };
  const [u] = await db
    .select({ name: users.displayName })
    .from(users)
    .where(inArray(users.id, [target]))
    .limit(1);
  return { giveTo: u?.name ?? null };
}

/** 후보 중 count 개를 한 번 뽑아 고정. 이미 뽑았으면 인자와 상관없이 그 결과. */
export async function drawPick(
  db: DbOrTx,
  a: AppAccess,
  rawKey: string,
  input: PickInput,
  now: Date,
): Promise<PickResult> {
  const key = drawKey(a, rawKey);
  const stored = await loadOrCreate(db, a, key, now, async () => {
    if (input.count > input.candidates.length) {
      throw errors.badRequest("뽑을 개수가 후보 수보다 많아요.");
    }
    const result = shuffle(input.candidates).slice(0, input.count);
    return { kind: "pick", candidates: input.candidates, count: input.count, result };
  });
  if (stored.kind !== "pick") throw kindMismatch();
  return { result: stored.result };
}

/** 섞은 멤버 순서대로 cards 를 한 장씩, 남는 사람은 rest. words 가 있으면 하나를 골라 {단어} 자리에. */
export function dealCards(
  userIds: readonly string[],
  input: Pick<DealInput, "cards" | "rest" | "words">,
): Record<string, string> {
  const word = input.words ? (shuffle(input.words)[0] as string) : null;
  const fillWord = (c: string) => (word === null ? c : c.split(DEAL_WORD).join(word));
  const order = shuffle(userIds);
  const out: Record<string, string> = {};
  order.forEach((u, i) => {
    out[u] = fillWord(i < input.cards.length ? (input.cards[i] as string) : input.rest);
  });
  return out;
}

/**
 * 역할 나눠 주기(마피아·라이어 게임 등): 처음 부를 때 지금 공간 멤버에게 나눠 고정하고,
 * 각자 자기 카드만 받습니다. 전체 표는 어떤 응답에도 나가지 않습니다(마니또와 같음).
 */
export async function drawDeal(
  db: DbOrTx,
  a: AppAccess,
  rawKey: string,
  input: DealInput,
  now: Date,
): Promise<DealResult> {
  const key = drawKey(a, rawKey);
  if (a.principal.kind !== "member") {
    throw errors.forbidden("역할 나눠 주기는 공간 멤버끼리만 할 수 있어요.");
  }
  const stored = await loadOrCreate(db, a, key, now, async () => {
    const rows = await db
      .select({ userId: spaceMembers.userId })
      .from(spaceMembers)
      .where(and(eq(spaceMembers.spaceId, a.spaceId), isNull(spaceMembers.leftAt)))
      .orderBy(asc(spaceMembers.joinedAt));
    if (rows.length < 2) throw errors.badRequest("두 명 이상일 때 나눠 줄 수 있어요.");
    if (input.cards.length > rows.length) {
      throw errors.badRequest(`카드가 사람 수(${rows.length}명)보다 많아요.`);
    }
    return {
      kind: "deal",
      cards: dealCards(
        rows.map((r) => r.userId),
        input,
      ),
    };
  });
  if (stored.kind !== "deal") throw kindMismatch();
  const card = Object.hasOwn(stored.cards, a.principal.userId)
    ? (stored.cards[a.principal.userId] as string)
    : null;
  return { card, total: Object.keys(stored.cards).length };
}

/** 다시 뽑기: 만든 사람만. 결과를 지우면 다음 호출이 새로 뽑습니다. */
export async function resetDraw(db: DbOrTx, a: AppAccess, rawKey: string) {
  const key = drawKey(a, rawKey);
  if (a.principal.kind !== "member" || a.principal.appRole !== "creator") {
    throw errors.forbidden("다시 뽑기는 앱을 만든 사람만 할 수 있어요.");
  }
  await db.delete(appKv).where(where(a, key));
  return { ok: true as const };
}
