import type { AppRecord, KvScope } from "@ourkit/schema";
import type { AppDataApi } from "./types";

/**
 * 편집기 미리보기용 데이터 API. 서버와 같은 모양이지만 메모리에만 저장되고 새로고침하면 사라집니다.
 * 권한·입력 검증은 하지 않습니다(미리보기에서는 내가 만든 사람).
 */
export function createMemoryDataApi(authorName = "나"): AppDataApi {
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
      add: async (data: Record<string, unknown>) => {
        idn += 1;
        const t = now();
        const rec: AppRecord = {
          id: `00000000-0000-4000-8000-${String(idn).padStart(12, "0")}`,
          collection: name,
          data,
          author: { kind: "member", userId: null, name: authorName, left: false },
          mine: true,
          createdAt: t,
          updatedAt: t,
          deleted: false,
          reveal: null,
        };
        rows(name).push({ seq: ++seq, rec });
        return rec;
      },
      update: async (recordId: string, patch: Record<string, unknown>) => {
        const row = find(name, recordId);
        row.rec = { ...row.rec, data: { ...row.rec.data, ...patch }, updatedAt: now() };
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
