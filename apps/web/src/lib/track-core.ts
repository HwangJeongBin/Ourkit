import {
  EVENT_BATCH_MAX,
  type EventBatch,
  type EventEnvelope,
  type SpaceKind,
  type TrackedEvent,
} from "@ourkit/schema";

/**
 * 사용 기록 모으기·보내기(설계 docs/usage-logging-design.md 3장). 브라우저에 기대지 않는 부분만 두어 테스트합니다.
 * - 모았다가 10초마다, 또는 화면을 떠날 때 한 번에 보냄(최대 50개씩)
 * - 보내기에 실패하면 다시 보내지 않고 버림(기록 때문에 화면이 느려지거나 요청이 쌓이지 않게)
 */

export interface TrackContext {
  spaceKind?: SpaceKind;
  /** 템플릿 id, 직접 만든 앱이면 "user" */
  template?: string;
}

/** 보내는 묶음(기록 하나하나의 모양까지 정한 것) */
export type SentBatch = Omit<EventBatch, "events"> & { events: EventEnvelope[] };

export interface TrackerDeps {
  send: (batch: SentBatch, keepalive: boolean) => Promise<unknown>;
  now: () => number;
  enabled: () => boolean;
  visitId: string;
  platform: EventBatch["platform"];
  appVer: string;
}

/** 보내지 못하고 쌓일 수 있는 최대 개수. 넘치면 오래된 것부터 버립니다. */
export const QUEUE_MAX = 200;

/** keepalive 요청 본문 한도(64KB)보다 작게. 넘는 묶음은 keepalive 없이 보냅니다. */
const KEEPALIVE_MAX = 60 * 1024;

interface Queued {
  ev: TrackedEvent;
  ctx: TrackContext;
  at: number;
}

export function createTracker(deps: TrackerDeps) {
  let queue: Queued[] = [];

  return {
    /** agoMs: 이미 지난 일을 나중에 남길 때(예: 지난 방문에 나간 기록) 그만큼 앞선 시각으로 */
    track(ev: TrackedEvent, ctx: TrackContext = {}, agoMs = 0) {
      if (!deps.enabled()) return;
      queue.push({ ev, ctx, at: deps.now() - Math.max(0, agoMs) });
      if (queue.length > QUEUE_MAX) queue.splice(0, queue.length - QUEUE_MAX);
    },
    /** 모인 기록을 보냅니다. 화면을 떠날 때는 keepalive 로 보내 페이지가 닫혀도 끝까지 가게 합니다. */
    flush(keepalive = false) {
      if (!deps.enabled()) {
        queue = [];
        return;
      }
      while (queue.length > 0) {
        const part = queue.splice(0, EVENT_BATCH_MAX);
        const t = deps.now();
        const batch: SentBatch = {
          visitId: deps.visitId,
          platform: deps.platform,
          appVer: deps.appVer,
          events: part.map(
            (q): EventEnvelope => ({
              name: q.ev.name,
              props: q.ev.props,
              ago: Math.max(0, Math.round(t - q.at)),
              ...q.ctx,
            }),
          ),
        };
        const small = new TextEncoder().encode(JSON.stringify(batch)).length <= KEEPALIVE_MAX;
        deps.send(batch, keepalive && small).catch(() => {});
      }
    },
    clear() {
      queue = [];
    },
    pending: () => queue.length,
  };
}

export type Tracker = ReturnType<typeof createTracker>;

/**
 * 화면 들어옴·나감(screen_view / screen_leave). 숨김(다른 앱으로 감)에서 돌아오면 다시 들어온 것으로 셉니다.
 * 떠날 때(숨김·닫음)는 모인 기록을 바로 보냅니다.
 */
export function createScreenTracker(tracker: Tracker, now: () => number) {
  let current: string | null = null;
  let since = 0;
  let away = false;

  const leave = (how: "nav" | "close" | "hidden") => {
    if (!current || away) return;
    tracker.track({
      name: "screen_leave",
      props: { screen: current, ms: Math.max(0, Math.round(now() - since)), how },
    });
  };

  return {
    current: () => current,
    enter(screen: string) {
      if (screen === current && !away) return;
      leave("nav");
      const from = current && current !== screen ? current : undefined;
      tracker.track({ name: "screen_view", props: from ? { screen, from } : { screen } });
      current = screen;
      since = now();
      away = false;
    },
    hidden() {
      leave("hidden");
      away = true;
      tracker.flush(true);
    },
    visible() {
      if (!away || !current) return;
      tracker.track({ name: "screen_view", props: { screen: current } });
      since = now();
      away = false;
    },
    closing() {
      leave("close");
      away = true;
      tracker.flush(true);
    },
  };
}

/** 라우터 이름(camelCase)을 기록용 화면 이름(snake_case)으로 */
export const screenName = (route: string) =>
  route.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`).slice(0, 40);

const ID = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[A-Za-z0-9_-]{16,})$/i;
const PLAIN = /^[a-z][a-z0-9-]{0,30}$/;

/**
 * 요청 경로를 경로 틀로 바꿉니다: id·토큰은 `:id`, 저장 키·모음 이름은 `:k`, 그 밖에 낯선 조각은 `:x`.
 * 예: /apps/0b7c…/kv/me/score → /apps/:id/kv/me/:k
 */
export function apiRoute(path: string): string {
  const segs = (path.split("?")[0] ?? "").split("/").filter(Boolean);
  const out = segs.map((s, i) => {
    if (segs[i - 2] === "kv" || segs[i - 1] === "collections") return ":k";
    if (ID.test(s)) return ":id";
    return PLAIN.test(s) ? s : ":x";
  });
  return `/${out.join("/")}`.slice(0, 80);
}
