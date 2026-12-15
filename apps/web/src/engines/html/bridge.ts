import type { OurkitClient } from "@ourkit/client";
import { OurkitApiError } from "@ourkit/client";
import {
  type AppRecord,
  DRAW_KEY,
  DealInput,
  HTML_SECRET_KEY,
  HtmlSecrets,
  LIVE_LIMITS,
  LocalItems,
  PickInput,
} from "@ourkit/schema";
import { z } from "zod";
import { shrinkPhoto } from "./photo-shrink";

/**
 * HTML 앱 연결 다리의 부모 쪽 처리기. 설계: docs/stage2-design.md 4장.
 * - 정해 둔 함수만 처리하고, 인자는 모양을 검사합니다(값 검사·권한은 서버가 다시 합니다).
 * - 어느 앱의 누구인지는 여기서 정합니다(appId 는 만들 때 고정). HTML 은 바꿀 수 없습니다.
 * - 내부 사용자 id 는 넘기지 않습니다(작성자는 이름과 나인지만).
 */
export interface BridgeApi {
  data: ReturnType<OurkitClient["apps"]["data"]>;
  html: ReturnType<OurkitClient["apps"]["htmlData"]>;
  /**
   * 만든 사람·편집자에게만 있음: 앱 안 설정 화면에서 비밀 정답·잠긴 내용을 읽고 저장.
   * 없으면(멤버) secret.get/set 은 거부합니다. 서버도 권한을 다시 확인합니다.
   */
  manage?: {
    secrets(): Promise<HtmlSecrets>;
    saveSecrets(next: HtmlSecrets): Promise<void>;
  };
  /**
   * 방 신호 보내기(⑫ 3-3, 공간 멤버만). 실시간 연결을 맡은 화면이 넘겨 줍니다.
   * 보낼 수 없으면 BridgeError(room_members_only·unavailable)를 던집니다. 없으면 unavailable.
   */
  room?: { send(data: unknown): void };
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

/** secret.set: 키마다 덮어쓰고, null 이면 그 키를 지웁니다. */
const SecretPatch = z
  .object({
    answers: z.record(secretKey, z.union([z.string(), z.array(z.string())]).nullable()).optional(),
    locked: z.record(secretKey, z.record(z.unknown()).nullable()).optional(),
  })
  .strict();

const ARGS = {
  ready: z.tuple([]),
  members: z.tuple([]),
  "me.get": z.tuple([key]),
  "me.set": z.tuple([key, z.unknown()]),
  "shared.get": z.tuple([key]),
  "shared.set": z.tuple([key, z.unknown()]),
  "collection.add": z.tuple([name, obj]),
  "collection.list": z.tuple([name]),
  "collection.update": z.tuple([name, id, obj]),
  "collection.remove": z.tuple([name, id]),
  "scores.submit": z.tuple([name, z.number().finite(), z.boolean()]),
  "scores.top": z.tuple([name, z.number().int().min(1).max(100), z.boolean().nullable()]),
  "local.set": z.tuple([LocalItems]),
  "secret.check": z.tuple([secretKey, z.string().max(500)]),
  "locked.open": z.tuple([secretKey]),
  "secret.get": z.tuple([]),
  "secret.set": z.tuple([SecretPatch]),
  "draw.manitto": z.tuple([drawKey]),
  "draw.pick": z.tuple([drawKey, PickInput.shape.candidates, PickInput.shape.count]),
  "draw.deal": z.tuple([
    drawKey,
    DealInput.shape.cards,
    DealInput.shape.rest,
    DealInput.shape.words.unwrap().nullable(),
  ]),
  // 사진(설계 11장): add 만 JSON 이 아닌 File(Blob) 을 그대로 받습니다.
  "photo.add": z.tuple([z.instanceof(Blob)]),
  "photo.list": z.tuple([]),
  "photo.get": z.tuple([id]),
  "photo.remove": z.tuple([id]),
  // 방 신호: JSON 값 하나(크기는 아래에서 바이트로 셈)
  "room.send": z.tuple([z.unknown()]),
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

function merge<T>(cur: Record<string, T>, patch?: Record<string, T | null>): Record<string, T> {
  const out = { ...cur };
  for (const [k, v] of Object.entries(patch ?? {})) {
    if (v === null) delete out[k];
    else out[k] = v;
  }
  return out;
}

/** keepalive 요청 본문 한도(64KB)보다 조금 작게 */
const KEEPALIVE_MAX = 60_000;
const keepalive = (items: LocalItems) => ({
  keepalive: new TextEncoder().encode(JSON.stringify({ items })).length <= KEEPALIVE_MAX,
});

export type Bridge = ((method: string, args: unknown[]) => Promise<BridgeResult>) & {
  /** 화면이 닫히거나 숨을 때: 기다리던 localStorage 저장을 바로(keepalive) 보냄 */
  flush(): void;
};

export interface BridgeOptions {
  /** 올리기 전 사진 줄이기(기본: 캔버스로 1600px JPEG). 테스트에서 바꿔 끼웁니다. */
  shrink?: (file: Blob) => Promise<{ bytes: Uint8Array; type: string }>;
  /** 방 신호 빈도 계산용 시계(테스트에서 바꿔 끼움) */
  now?: () => number;
}

/** 서버를 거치지 않고 연결 다리가 바로 거절할 때(방 신호). 코드는 실행 칸의 OurkitError.code 로 그대로 갑니다. */
export class BridgeError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const ROOM_OFF = "지금은 함께 보기 연결이 없어요. 잠시 뒤 다시 해 주세요.";

/** 실시간 연결(LiveChannel 모양)로 방 신호를 보내는 처리기. 링크 참여자·연결 전에는 거부 */
export function liveRoom(
  get: () => { room(): boolean | null; send(data: unknown): boolean } | null,
): NonNullable<BridgeApi["room"]> {
  return {
    send(data) {
      const live = get();
      if (live?.room() === false) {
        throw new BridgeError("room_members_only", "방은 공간 멤버만 쓸 수 있어요.");
      }
      if (!live || !live.send(data)) throw new BridgeError("unavailable", ROOM_OFF);
    },
  };
}

export function createBridge(
  api: BridgeApi,
  app: { title: string },
  opts: BridgeOptions = {},
): Bridge {
  const shrink = opts.shrink ?? shrinkPhoto;
  const now = opts.now ?? Date.now;
  /**
   * localStorage 저장은 마지막 내용만 남기고 한 번에 하나씩 보냅니다(순서 뒤바뀜 방지).
   * keepalive 로 보내 화면을 새로고침·닫아도 이미 보낸 저장은 끝까지 갑니다.
   */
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
            last = await api.html.local.set(next, keepalive(next));
          }
          return last;
        } finally {
          localRunning = null;
        }
      })();
    }
    return localRunning.then(() => true);
  }

  /** 방 신호: 서버와 같은 크기·빈도 한도를 여기서 먼저 확인해 바로 알려 줍니다(서버도 다시 확인). */
  let rate = { sec: -1, n: 0 };
  function sendSignal(data: unknown) {
    if (!api.room) throw new BridgeError("unavailable", ROOM_OFF);
    const json = JSON.stringify(data ?? null);
    if (new TextEncoder().encode(json).length > LIVE_LIMITS.maxSignalBytes) {
      throw new BridgeError(
        "too_big",
        `신호는 ${LIVE_LIMITS.maxSignalBytes}바이트까지 보낼 수 있어요.`,
      );
    }
    const sec = Math.floor(now() / 1000);
    if (rate.sec !== sec) rate = { sec, n: 0 };
    if (rate.n >= LIVE_LIMITS.signalsPerSecond) {
      throw new BridgeError("rate_limited", "신호를 너무 자주 보내고 있어요.");
    }
    rate.n++;
    api.room.send(data ?? null);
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

  function manager() {
    if (!api.manage) {
      throw new OurkitApiError(403, "forbidden", "만든 사람과 편집자만 할 수 있어요.");
    }
    return api.manage;
  }

  async function run(method: Method, args: unknown[]): Promise<unknown> {
    switch (method) {
      case "ready": {
        const { members } = await api.html.members();
        return {
          me: { name: members.find((m) => m.isMe)?.name ?? "", canEdit: !!api.manage },
          app: { title: app.title },
        };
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
      case "shared.set": {
        const [k, v] = ARGS["shared.set"].parse(args);
        await api.data.storage.set(k, v ?? null, "shared");
        return true;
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
      case "secret.get": {
        return manager().secrets();
      }
      case "secret.set": {
        const [patch] = ARGS["secret.set"].parse(args);
        const m = manager();
        const cur = await m.secrets();
        const next = HtmlSecrets.parse({
          answers: merge<unknown>(cur.answers, patch.answers),
          locked: merge<unknown>(cur.locked, patch.locked),
        });
        await m.saveSecrets(next);
        return true;
      }
      case "draw.manitto": {
        const [k] = ARGS["draw.manitto"].parse(args);
        return api.html.draws(k).manitto();
      }
      case "draw.deal": {
        const [k, cards, rest, words] = ARGS["draw.deal"].parse(args);
        return api.html.draws(k).deal({ cards, rest, ...(words ? { words } : {}) });
      }
      case "draw.pick": {
        const [k, candidates, count] = ARGS["draw.pick"].parse(args);
        return (await api.html.draws(k).pick({ candidates, count })).result;
      }
      case "photo.add": {
        const [file] = ARGS["photo.add"].parse(args);
        const p = await shrink(file);
        return api.html.photos.upload(p.bytes, p.type);
      }
      case "photo.list": {
        const { photos } = await api.html.photos.list();
        return photos.map((p) => ({
          id: p.id,
          author: p.author,
          canRemove: p.canRemove,
          createdAt: p.createdAt,
        }));
      }
      case "photo.get": {
        const [pid] = ARGS["photo.get"].parse(args);
        const p = await api.html.photos.get(pid);
        // 칸으로 넘길 땐 딱 그 바이트만 담은 ArrayBuffer 로(복사되어 넘어감)
        const bytes = p.bytes.buffer.slice(
          p.bytes.byteOffset,
          p.bytes.byteOffset + p.bytes.byteLength,
        );
        return { bytes, type: p.type };
      }
      case "photo.remove": {
        const [pid] = ARGS["photo.remove"].parse(args);
        await api.html.photos.remove(pid);
        return true;
      }
      case "room.send": {
        const [data] = ARGS["room.send"].parse(args);
        sendSignal(data);
        return true;
      }
    }
  }

  function flush() {
    if (!localPending) return;
    const next = localPending;
    localPending = null;
    void api.html.local.set(next, keepalive(next)).catch(() => {});
  }

  async function handle(method: string, args: unknown[]): Promise<BridgeResult> {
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
      if (e instanceof OurkitApiError || e instanceof BridgeError) {
        return { ok: false, error: { code: e.code, message: e.message } };
      }
      return { ok: false, error: { code: "error", message: "요청을 처리하지 못했어요." } };
    }
  }
  return Object.assign(handle, { flush });
}
