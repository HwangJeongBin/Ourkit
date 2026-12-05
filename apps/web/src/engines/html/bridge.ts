import type { OurkitClient } from "@ourkit/client";
import { OurkitApiError } from "@ourkit/client";
import { type AppRecord, DRAW_KEY, HTML_SECRET_KEY, LocalItems, PickInput } from "@ourkit/schema";
import { z } from "zod";

/**
 * HTML 앱 연결 다리의 부모 쪽 처리기. 설계: docs/stage2-design.md 4장.
 * - 정해 둔 함수만 처리하고, 인자는 모양을 검사합니다(값 검사·권한은 서버가 다시 합니다).
 * - 어느 앱의 누구인지는 여기서 정합니다(appId 는 만들 때 고정). HTML 은 바꿀 수 없습니다.
 * - 내부 사용자 id 는 넘기지 않습니다(작성자는 이름과 나인지만).
 */
export interface BridgeApi {
  data: ReturnType<OurkitClient["apps"]["data"]>;
  html: ReturnType<OurkitClient["apps"]["htmlData"]>;
}

export interface BridgeRecord {
  id: string;
  data: Record<string, unknown>;
  author: { name: string; isMe: boolean };
  createdAt: string;
  updatedAt: string;
}

export type BridgeResult =
  | { ok: true; value: unknown }
  | { ok: false; error: { code: string; message: string } };

const name = z.string().min(1).max(40);
const key = z.string().min(1).max(100);
const obj = z.record(z.unknown());
const id = z.string().min(1).max(64);
const secretKey = z.string().regex(HTML_SECRET_KEY);
const drawKey = z.string().regex(DRAW_KEY);

const ARGS = {
  ready: z.tuple([]),
  members: z.tuple([]),
  "me.get": z.tuple([key]),
  "me.set": z.tuple([key, z.unknown()]),
  "shared.get": z.tuple([key]),
  "collection.add": z.tuple([name, obj]),
  "collection.list": z.tuple([name]),
  "collection.update": z.tuple([name, id, obj]),
  "collection.remove": z.tuple([name, id]),
  "scores.submit": z.tuple([name, z.number().finite(), z.boolean()]),
  "scores.top": z.tuple([name, z.number().int().min(1).max(100), z.boolean().nullable()]),
  "local.set": z.tuple([LocalItems]),
  "secret.check": z.tuple([secretKey, z.string().max(500)]),
  "locked.open": z.tuple([secretKey]),
  "draw.manitto": z.tuple([drawKey]),
  "draw.pick": z.tuple([drawKey, PickInput.shape.candidates, PickInput.shape.count]),
} as const;

type Method = keyof typeof ARGS;

/** 목록은 커서로 모두 받아(앱당 5,000개 한도) 지운 것을 빼고 만든 순서로 돌려줍니다. */
const LIST_PAGES_MAX = 60;

function toRecord(r: AppRecord): BridgeRecord {
  return {
    id: r.id,
    data: r.data,
    author: { name: r.author.name, isMe: r.mine },
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export function createBridge(api: BridgeApi, app: { title: string }) {
  /** localStorage 저장은 마지막 내용만 남기고 한 번에 하나씩 보냅니다(순서 뒤바뀜 방지). */
  let localPending: LocalItems | null = null;
  let localRunning: Promise<unknown> | null = null;
  function saveLocal(items: LocalItems): Promise<unknown> {
    localPending = items;
    if (!localRunning) {
      localRunning = (async () => {
        try {
          let last: unknown = null;
          while (localPending) {
            const next = localPending;
            localPending = null;
            last = await api.html.local.set(next);
          }
          return last;
        } finally {
          localRunning = null;
        }
      })();
    }
    return localRunning.then(() => true);
  }

  async function listAll(collection: string): Promise<BridgeRecord[]> {
    const byId = new Map<string, AppRecord>();
    let after: string | null = null;
    for (let i = 0; i < LIST_PAGES_MAX; i++) {
      const page = await api.data.collection(collection).list({ after, limit: 100 });
      for (const r of page.records) byId.set(r.id, r);
      after = page.cursor;
      if (!page.hasMore) break;
    }
    return [...byId.values()]
      .filter((r) => !r.deleted)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map(toRecord);
  }

  async function run(method: Method, args: unknown[]): Promise<unknown> {
    switch (method) {
      case "ready": {
        const { members } = await api.html.members();
        return { me: { name: members.find((m) => m.isMe)?.name ?? "" }, app: { title: app.title } };
      }
      case "members":
        return (await api.html.members()).members;
      case "me.get": {
        const [k] = ARGS["me.get"].parse(args);
        return (await api.data.storage.get(k, "me")).value ?? null;
      }
      case "me.set": {
        const [k, v] = ARGS["me.set"].parse(args);
        await api.data.storage.set(k, v ?? null, "me");
        return true;
      }
      case "shared.get": {
        const [k] = ARGS["shared.get"].parse(args);
        return (await api.data.storage.get(k, "shared")).value ?? null;
      }
      case "collection.add": {
        const [c, d] = ARGS["collection.add"].parse(args);
        return toRecord(await api.data.collection(c).add(d));
      }
      case "collection.list": {
        const [c] = ARGS["collection.list"].parse(args);
        return listAll(c);
      }
      case "collection.update": {
        const [c, rid, d] = ARGS["collection.update"].parse(args);
        return toRecord(await api.data.collection(c).update(rid, d));
      }
      case "collection.remove": {
        const [c, rid] = ARGS["collection.remove"].parse(args);
        await api.data.collection(c).remove(rid);
        return true;
      }
      case "scores.submit": {
        const [c, score, lowerIsBetter] = ARGS["scores.submit"].parse(args);
        return api.html.scores(c).submit({ score, lowerIsBetter });
      }
      case "scores.top": {
        const [c, n, lower] = ARGS["scores.top"].parse(args);
        const q = lower === null ? { n } : { n, lowerIsBetter: lower };
        return (await api.html.scores(c).top(q)).scores;
      }
      case "local.set": {
        const [items] = ARGS["local.set"].parse(args);
        return saveLocal(items);
      }
      case "secret.check": {
        const [k, answer] = ARGS["secret.check"].parse(args);
        return api.html.secret(k).check(answer);
      }
      case "locked.open": {
        const [k] = ARGS["locked.open"].parse(args);
        const r = await api.html.locked(k).open();
        if (r.open) return { open: true, content: r.content };
        const out: { open: false; until?: string; needs?: string } = { open: false };
        if (r.until) out.until = r.until;
        if (r.needs) out.needs = r.needs;
        return out;
      }
      case "draw.manitto": {
        const [k] = ARGS["draw.manitto"].parse(args);
        return api.html.draws(k).manitto();
      }
      case "draw.pick": {
        const [k, candidates, count] = ARGS["draw.pick"].parse(args);
        return (await api.html.draws(k).pick({ candidates, count })).result;
      }
    }
  }

  return async function handle(method: string, args: unknown[]): Promise<BridgeResult> {
    if (!Object.hasOwn(ARGS, method)) {
      return { ok: false, error: { code: "unknown_method", message: `없는 함수예요: ${method}` } };
    }
    try {
      return { ok: true, value: await run(method as Method, args) };
    } catch (e) {
      if (e instanceof z.ZodError) {
        return {
          ok: false,
          error: { code: "bad_request", message: "함수에 넘긴 값의 모양이 맞지 않아요." },
        };
      }
      if (e instanceof OurkitApiError) {
        return { ok: false, error: { code: e.code, message: e.message } };
      }
      return { ok: false, error: { code: "error", message: "요청을 처리하지 못했어요." } };
    }
  };
}
