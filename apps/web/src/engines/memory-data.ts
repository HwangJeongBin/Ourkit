import type { AppRecord, KvScope } from "@ourkit/schema";
import type { AppDataApi } from "./types";

type Data = Record<string, unknown>;

/** 서버의 엔진 처리(apps/api records.ts HOOKS)를 미리보기에서 흉내 냅니다. */
export interface MemoryHooks {
  add?: (input: Data) => { data: Data; reveal?: Data | null };
  patch?: (current: Data, input: Data) => Data;
}

export interface MemoryDataOptions {
  authorName?: string;
  /** 컬렉션 이름 → 처리 */
  hooks?: Record<string, MemoryHooks>;
  /** 처음부터 들어 있을 기록(컬렉션 이름 → 입력). add 처리를 거칩니다. */
  seed?: Record<string, readonly Data[]> | null;
}

/**
 * 편집기 미리보기용 데이터 API. 서버와 같은 모양이지만 메모리에만 저장되고 새로고침하면 사라집니다.
 * 권한·입력 검증은 하지 않습니다(미리보기에서는 내가 만든 사람).
 */
export function createMemoryDataApi(opts: MemoryDataOptions = {}): AppDataApi {
  const authorName = opts.authorName ?? "나";
  const kv = new Map<string, unknown>();
  const cols = new Map<string, { seq: number; rec: AppRecord }[]>();
  let seq = 0;
  let idn = 0;
  const now = () => new Date().toISOString();
  const rows = (name: string) => {
    const existing = cols.get(name);
    if (existing) return existing;
    const created: { seq: number; rec: AppRecord }[] = [];
    cols.set(name, created);
    return created;
  };
  const find = (name: string, id: string) => {
    const row = rows(name).find((x) => x.rec.id === id && !x.rec.deleted);
    if (!row) throw new Error("not found");
    return row;
  };
  const insert = (name: string, input: Data) => {
    idn += 1;
    // 넣은 순서가 만든 시각 순서와 같도록 1ms 씩 차이를 둡니다.
    const t = new Date(Date.now() + idn).toISOString();
    const out = opts.hooks?.[name]?.add?.(input) ?? { data: input };
    const rec: AppRecord = {
      id: `00000000-0000-4000-8000-${String(idn).padStart(12, "0")}`,
      collection: name,
      data: out.data,
      author: { kind: "member", userId: null, name: authorName, left: false },
      mine: true,
      createdAt: t,
      updatedAt: t,
      deleted: false,
      reveal: out.reveal ?? null,
    };
    rows(name).push({ seq: ++seq, rec });
    return rec;
  };
  for (const [name, list] of Object.entries(opts.seed ?? {})) {
    for (const input of list) insert(name, input);
  }

  return {
    storage: {
      get: async (key: string, scope: KvScope = "shared") => ({
        key,
        value: kv.get(`${scope}:${key}`) ?? null,
      }),
      set: async (key: string, value: unknown, scope: KvScope = "shared") => {
        if (value === null) kv.delete(`${scope}:${key}`);
        else kv.set(`${scope}:${key}`, value);
        return { key, value: value ?? null };
      },
    },
    collection: (name: string) => ({
      list: async (q: { after?: string | null; limit?: number } = {}) => {
        const after = q.after ? Number(q.after) : 0;
        const records = rows(name)
          .filter((x) => x.seq > after && (after > 0 || !x.rec.deleted))
          .sort((a, b) => a.seq - b.seq)
          .map((x) => x.rec);
        return { records, cursor: seq ? String(seq) : (q.after ?? null), hasMore: false };
      },
      add: async (data: Data) => insert(name, data),
      update: async (recordId: string, patch: Data) => {
        const row = find(name, recordId);
        const hook = opts.hooks?.[name]?.patch;
        const data = hook ? hook(row.rec.data, patch) : { ...row.rec.data, ...patch };
        row.rec = { ...row.rec, data, updatedAt: now() };
        row.seq = ++seq;
        return row.rec;
      },
      remove: async (recordId: string) => {
        const row = find(name, recordId);
        row.rec = { ...row.rec, deleted: true, data: {}, updatedAt: now() };
        row.seq = ++seq;
        return { ok: true as const };
      },
    }),
  };
}
