import type { AppRecord } from "@ourkit/schema";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLiveChannel, useLiveStatus } from "../lib/live";
import type { AppDataApi } from "./types";

/** 실시간 연결이 없을 때(미리보기·연결 끊김) 다시 불러오는 간격 */
export const POLL_MS = 10_000;
/** 실시간 연결이 살아 있을 때의 보조 다시 불러오기(놓친 알림 대비) */
export const LIVE_POLL_MS = 60_000;

/** 받은 기록(삭제 표시 포함)을 기존 목록에 합칩니다. 만든 순서로 정렬합니다. */
export function mergeRecords(map: Map<string, AppRecord>, incoming: readonly AppRecord[]) {
  for (const r of incoming) {
    if (r.deleted) map.delete(r.id);
    else map.set(r.id, r);
  }
  return [...map.values()].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
}

/**
 * 컬렉션을 불러오고, 바뀌었다는 알림(실시간 연결)·화면에 돌아올 때 커서 뒤로 바뀐 것만 다시 받습니다.
 * 연결이 살아 있으면 60초, 없거나 끊기면 10초마다 보조로 다시 받습니다.
 * 내가 바꾼 기록은 응답으로 바로 반영합니다.
 */
export function useCollection(data: AppDataApi, name: string, pollMs = POLL_MS) {
  const live = useLiveChannel();
  const liveOpen = useLiveStatus(live) === "open";
  const every = liveOpen ? Math.max(pollMs, LIVE_POLL_MS) : pollMs;
  const col = useMemo(() => data.collection(name), [data, name]);
  const [records, setRecords] = useState<AppRecord[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const map = useRef(new Map<string, AppRecord>());
  const cursor = useRef<string | null>(null);
  const inflight = useRef<Promise<void> | null>(null);
  /** 받는 중에 또 바뀜: 끝나면 한 번 더 받음(그사이 바뀐 것을 놓치지 않게) */
  const again = useRef(false);

  const apply = useCallback((incoming: readonly AppRecord[]) => {
    setRecords(mergeRecords(map.current, incoming));
  }, []);

  const refresh = useCallback(() => {
    if (inflight.current) {
      again.current = true;
      return inflight.current;
    }
    const run = (async () => {
      try {
        do {
          again.current = false;
          for (;;) {
            const page = await col.list({ after: cursor.current });
            cursor.current = page.cursor ?? cursor.current;
            apply(page.records);
            if (!page.hasMore) break;
          }
        } while (again.current);
        setError(null);
      } catch (e) {
        setError(e);
      } finally {
        inflight.current = null;
      }
    })();
    inflight.current = run;
    return run;
  }, [col, apply]);

  useEffect(() => {
    map.current = new Map();
    cursor.current = null;
    setRecords(null);
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!live) return;
    const offChanged = live.on("changed", (target, n) => {
      if (target === "records" && n === name) void refresh();
    });
    const offBack = live.on("reconnected", () => void refresh());
    return () => {
      offChanged();
      offBack();
    };
  }, [live, name, refresh]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, every);
    const onShow = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("focus", onShow);
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onShow);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [refresh, every]);

  const add = useCallback(
    async (d: Record<string, unknown>) => {
      const r = await col.add(d);
      apply([r]);
      return r;
    },
    [col, apply],
  );
  const update = useCallback(
    async (id: string, patch: Record<string, unknown>) => {
      const r = await col.update(id, patch);
      apply([r]);
      return r;
    },
    [col, apply],
  );
  const remove = useCallback(
    async (id: string) => {
      await col.remove(id);
      const prev = map.current.get(id);
      if (prev) apply([{ ...prev, deleted: true }]);
    },
    [col, apply],
  );

  return { records, error, refresh, add, update, remove };
}
