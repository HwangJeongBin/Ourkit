import { createHash } from "node:crypto";
import { errorSig } from "@ourkit/schema";
import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import type { DbOrTx } from "../db/client";
import { deploys, errorGroups, incidents, observeRuns, requestStats } from "../db/schema";
import type { Release } from "../lib/release";

/**
 * 장애 감지 1단계(docs/incident-pipeline-design.md 5·6장): 오류 묶기, 분 단위 요청 지표, 5분 판정, 장애 묶기.
 * 지금은 기록만 합니다(shadow). 일감·알림은 2단계에서 incidents.notified_at 이 빈 것을 보고 붙입니다.
 */

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

/** 판정 기준(6.1). 2주 기록을 본 뒤 조정합니다. */
export const RULES = {
  /** 새 오류: 처음 본 지 이 안에서 */
  newErrorWindowMin: 60,
  newErrorMinCount: 3,
  /** 배포(그 버전을 처음 본 때) 뒤 이 안에 처음 난 오류는 심각도 높음 */
  afterDeployMin: 60,
  /** 오류율: 지난 이만큼의 /v1 요청에서 */
  errorRateWindowMin: 5,
  /** 요청이 적으면 1~2건 실패로도 비율이 튀므로 이만큼은 있어야 판정 */
  errorRateMinRequests: 50,
  errorRateRatio: 0.02,
  /** 조건이 이만큼 안 맞으면 잠잠해짐(resolved) */
  resolveAfterMin: 30,
  /** 해결 뒤 이 안에 또 나면 같은 장애를 다시 엶 */
  reopenWithinDays: 7,
  /** 느린 요청 기준(지표에 셈만, 규칙은 나중에) */
  slowMs: 1500,
  /** 판정 간격 */
  detectEveryMin: 5,
} as const;

/** 보관 기간(일) */
export const OBS_RETENTION = { requestStats: 14, errorGroups: 90, incidents: 180, deploys: 180 };

// ─── 오류 지문 ──────────────────────────────────────────────

export type ErrorWhere = "api" | "cron" | "live";

export interface ErrorShape {
  fingerprint: string;
  where: ErrorWhere;
  name: string;
  /** 정규화한 메시지(사용자 글·숫자·id 가 남지 않게) */
  message: string;
  route: string | null;
  /** 스택 맨 위의 우리 함수 이름(번들 안 줄 번호는 빌드마다 바뀌어 넣지 않음) */
  frame: string | null;
}

/** 사용 기록의 오류 서명(errorSig) 앞에 uuid·긴 토큰을 먼저 지웁니다. 숫자만 #로 바꾸면 16진 id 가 남기 때문 */
export function normalizeMessage(message: string): string {
  return errorSig(
    message
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>")
      .replace(/[A-Za-z0-9_-]{20,}/g, "<tok>"),
  );
}

const FRAMEWORK_FRAME =
  /^(?:new Promise|Promise\.|Array\.|Object\.<anonymous>|process\.|node:|dispatch$|compose$|Hono|async Promise)/;

/** 스택에서 맨 위 함수 이름. 이름 없는 프레임·프레임워크 프레임은 건너뜁니다. */
export function topFrame(stack: string | undefined): string | null {
  for (const line of stack?.split("\n").slice(1) ?? []) {
    const m = line.match(/^\s*at (?:async )?([^\s(]+) \(/);
    const fn = m?.[1];
    if (!fn || FRAMEWORK_FRAME.test(fn)) continue;
    if (/node_modules/.test(line)) continue;
    return fn.slice(0, 80);
  }
  return null;
}

export function errorShape(where: ErrorWhere, err: unknown, route: string | null): ErrorShape {
  const name = err instanceof Error ? err.name || "Error" : "NonError";
  const raw = err instanceof Error ? err.message : String(err);
  const message = normalizeMessage(raw) || "(메시지 없음)";
  const frame = err instanceof Error ? topFrame(err.stack) : null;
  const fingerprint = createHash("sha256")
    .update([where, name, message, route ?? "", frame ?? ""].join("\n"))
    .digest("hex")
    .slice(0, 16);
  return { fingerprint, where, name: name.slice(0, 80), message, route, frame };
}

export async function recordError(db: DbOrTx, e: ErrorShape, release: Release, now: Date) {
  await db
    .insert(errorGroups)
    .values({
      ...e,
      count: 1,
      firstSeenAt: now,
      lastSeenAt: now,
      firstRelease: release.sha,
      lastRelease: release.sha,
    })
    .onConflictDoUpdate({
      target: errorGroups.fingerprint,
      set: {
        count: sql`${errorGroups.count} + 1`,
        lastSeenAt: sql`greatest(${errorGroups.lastSeenAt}, excluded.last_seen_at)`,
        lastRelease: release.sha,
      },
    });
}

// ─── 요청 지표 ──────────────────────────────────────────────

export interface StatsBucket {
  minute: number;
  route: string;
  release: string;
  total: number;
  s4xx: number;
  s5xx: number;
  s429: number;
  slow: number;
  msSum: number;
}

/**
 * isolate 안에서 분 단위로 요청을 셉니다. 분이 바뀐 뒤 처음 오는 요청이 지난 분 묶음을 꺼내 DB 에 더합니다.
 * isolate 가 내려가면 마지막 분 일부를 잃을 수 있습니다(비율 판정에는 충분).
 */
export function createRequestStats() {
  const buckets = new Map<string, StatsBucket>();
  return {
    add(at: Date, route: string, release: string, status: number, ms: number) {
      const minute = Math.floor(at.getTime() / MIN) * MIN;
      const key = `${minute}\n${route}\n${release}`;
      let b = buckets.get(key);
      if (!b) {
        b = { minute, route, release, total: 0, s4xx: 0, s5xx: 0, s429: 0, slow: 0, msSum: 0 };
        buckets.set(key, b);
      }
      b.total++;
      if (status === 429) b.s429++;
      if (status >= 400 && status < 500) b.s4xx++;
      if (status >= 500) b.s5xx++;
      if (ms > RULES.slowMs) b.slow++;
      b.msSum += Math.max(0, Math.round(ms));
    },
    /** 지금 분보다 앞선 묶음을 꺼냅니다(꺼낸 것은 지움). */
    takeDue(now: Date): StatsBucket[] {
      const current = Math.floor(now.getTime() / MIN) * MIN;
      const due: StatsBucket[] = [];
      for (const [k, b] of buckets) {
        if (b.minute < current) {
          due.push(b);
          buckets.delete(k);
        }
      }
      return due;
    },
    get size() {
      return buckets.size;
    },
  };
}

export async function writeRequestStats(db: DbOrTx, due: StatsBucket[]) {
  if (due.length === 0) return;
  const add = (col: string) => sql.raw(`"request_stats"."${col}" + excluded."${col}"`);
  await db
    .insert(requestStats)
    .values(due.map((b) => ({ ...b, minute: new Date(b.minute) })))
    .onConflictDoUpdate({
      target: [requestStats.minute, requestStats.route, requestStats.release],
      set: {
        total: add("total"),
        s4xx: add("s4xx"),
        s5xx: add("s5xx"),
        s429: add("s429"),
        slow: add("slow"),
        msSum: add("ms_sum"),
      },
    });
}

/** 이 버전을 처음 본 때를 남깁니다(이미 있으면 그대로). 버전 id 를 모르는 로컬은 남기지 않습니다. */
export async function noteDeploy(db: DbOrTx, release: Release, now: Date) {
  if (!release.versionId) return;
  await db
    .insert(deploys)
    .values({ versionId: release.versionId, sha: release.sha, firstSeenAt: now })
    .onConflictDoNothing();
}

// ─── 판정 ──────────────────────────────────────────────────

type Severity = "medium" | "high" | "critical";

interface Candidate {
  key: string;
  rule: string;
  severity: Severity;
  title: string;
  detail: Record<string, unknown>;
  /** 마지막으로 조건이 맞은 때(오류는 마지막 발생 시각) */
  at: Date;
  /** 열린·최근 해결된 장애가 있을 때만 이어 붙이는 후보(새로 열지는 않음) */
  continueOnly?: boolean;
}

export interface DetectResult {
  opened: string[];
  reopened: string[];
  updated: string[];
  resolved: number;
}

const errorKey = (fingerprint: string) => `error:${fingerprint}`;

async function errorCandidates(db: DbOrTx, now: Date): Promise<Candidate[]> {
  const sinceNew = new Date(now.getTime() - RULES.newErrorWindowMin * MIN);
  const sinceQuiet = new Date(now.getTime() - RULES.resolveAfterMin * MIN);
  const fresh = await db
    .select()
    .from(errorGroups)
    .where(
      and(
        gte(errorGroups.firstSeenAt, sinceNew),
        gte(errorGroups.lastSeenAt, sinceQuiet),
        gte(errorGroups.count, RULES.newErrorMinCount),
      ),
    );

  // 이미 장애로 잡힌 오류가 계속 나거나(열림), 해결 뒤 다시 남(최근 해결)
  const reopenSince = new Date(now.getTime() - RULES.reopenWithinDays * DAY);
  const ongoing = await db
    .selectDistinctOn([errorGroups.fingerprint], { g: errorGroups })
    .from(errorGroups)
    .innerJoin(incidents, eq(incidents.key, sql`'error:' || ${errorGroups.fingerprint}`))
    .where(
      and(
        gte(errorGroups.lastSeenAt, sinceQuiet),
        sql`(${incidents.status} = 'open' or (${incidents.resolvedAt} >= ${reopenSince.toISOString()}::timestamptz and ${incidents.resolvedAt} < ${errorGroups.lastSeenAt}))`,
      ),
    );

  const out = new Map<string, Candidate>();
  for (const g of fresh) {
    const [d] = await db
      .select({ at: sql<Date | null>`min(${deploys.firstSeenAt})`.mapWith(deploys.firstSeenAt) })
      .from(deploys)
      .where(eq(deploys.sha, g.firstRelease));
    const deployAt = d?.at ?? null;
    const afterDeploy =
      deployAt !== null &&
      g.firstSeenAt.getTime() - deployAt.getTime() <= RULES.afterDeployMin * MIN;
    out.set(g.fingerprint, {
      key: errorKey(g.fingerprint),
      rule: afterDeploy ? "deploy_new_error" : "new_error",
      severity: afterDeploy ? "high" : "medium",
      title: `${afterDeploy ? "배포 뒤 새 오류" : "새 오류"}: ${g.name}: ${g.message} (${g.route ?? g.where})`,
      detail: errorDetail(g, deployAt),
      at: g.lastSeenAt,
    });
  }
  for (const { g } of ongoing) {
    if (out.has(g.fingerprint)) continue;
    out.set(g.fingerprint, {
      key: errorKey(g.fingerprint),
      rule: "new_error",
      severity: "medium",
      title: `오류: ${g.name}: ${g.message} (${g.route ?? g.where})`,
      detail: errorDetail(g, null),
      at: g.lastSeenAt,
      continueOnly: true,
    });
  }
  return [...out.values()];
}

function errorDetail(g: typeof errorGroups.$inferSelect, deployAt: Date | null) {
  return {
    fingerprint: g.fingerprint,
    where: g.where,
    name: g.name,
    message: g.message,
    route: g.route,
    frame: g.frame,
    count: g.count,
    firstSeenAt: g.firstSeenAt.toISOString(),
    firstRelease: g.firstRelease,
    lastRelease: g.lastRelease,
    ...(deployAt ? { deployAt: deployAt.toISOString() } : {}),
  };
}

async function errorRateCandidate(db: DbOrTx, now: Date): Promise<Candidate | null> {
  // 지표는 분이 바뀐 뒤에 쓰이므로 1분을 더 봅니다.
  const since = new Date(now.getTime() - (RULES.errorRateWindowMin + 1) * MIN);
  const rows = await db
    .select({
      route: requestStats.route,
      release: requestStats.release,
      total: sql<number>`sum(${requestStats.total})`.mapWith(Number),
      s5xx: sql<number>`sum(${requestStats.s5xx})`.mapWith(Number),
    })
    .from(requestStats)
    .where(gte(requestStats.minute, since))
    .groupBy(requestStats.route, requestStats.release);
  const total = rows.reduce((n, r) => n + r.total, 0);
  const s5xx = rows.reduce((n, r) => n + r.s5xx, 0);
  if (total < RULES.errorRateMinRequests || s5xx / total <= RULES.errorRateRatio) return null;
  const top = rows
    .filter((r) => r.s5xx > 0)
    .sort((a, b) => b.s5xx - a.s5xx)
    .slice(0, 3)
    .map((r) => ({ route: r.route, release: r.release, s5xx: r.s5xx, total: r.total }));
  const pct = Math.round((s5xx / total) * 1000) / 10;
  return {
    key: "error_rate",
    rule: "error_rate",
    severity: "high",
    title: `오류율 급증: 최근 ${RULES.errorRateWindowMin}분 5xx ${pct}% (${s5xx}/${total})`,
    detail: {
      total,
      s5xx,
      ratio: s5xx / total,
      top,
      releases: [...new Set(rows.map((r) => r.release))],
    },
    at: now,
  };
}

/**
 * 5분마다(예약 작업) 부릅니다. 규칙에 맞는 것을 장애로 열거나 이어 붙이고, 잠잠해진 것을 해결로 바꿉니다.
 * 같은 key 의 장애는 열려 있는 동안 하나뿐이고(부분 유일 색인), 해결 뒤 7일 안에 또 나면 다시 엽니다.
 */
export async function detectIncidents(db: DbOrTx, now: Date): Promise<DetectResult> {
  const result: DetectResult = { opened: [], reopened: [], updated: [], resolved: 0 };
  const candidates = await errorCandidates(db, now);
  const rate = await errorRateCandidate(db, now);
  if (rate) candidates.push(rate);

  const reopenSince = new Date(now.getTime() - RULES.reopenWithinDays * DAY);
  for (const c of candidates) {
    const [open] = await db
      .select({ id: incidents.id })
      .from(incidents)
      .where(and(eq(incidents.key, c.key), eq(incidents.status, "open")));
    if (open) {
      await db
        .update(incidents)
        .set({
          lastAt: sql`greatest(${incidents.lastAt}, ${c.at.toISOString()}::timestamptz)`,
          hits: sql`${incidents.hits} + 1`,
          detail: c.detail,
        })
        .where(eq(incidents.id, open.id));
      result.updated.push(c.key);
      continue;
    }
    const [recent] = await db
      .select({ id: incidents.id })
      .from(incidents)
      .where(
        and(
          eq(incidents.key, c.key),
          eq(incidents.status, "resolved"),
          gte(incidents.resolvedAt, reopenSince),
        ),
      )
      .orderBy(desc(incidents.resolvedAt))
      .limit(1);
    if (recent) {
      await db
        .update(incidents)
        .set({
          status: "open",
          resolvedAt: null,
          lastAt: c.at,
          hits: sql`${incidents.hits} + 1`,
          reopened: sql`${incidents.reopened} + 1`,
          detail: c.detail,
        })
        .where(eq(incidents.id, recent.id));
      result.reopened.push(c.key);
      logIncident("다시 열림", c);
      continue;
    }
    if (c.continueOnly) continue;
    const inserted = await db
      .insert(incidents)
      .values({
        key: c.key,
        rule: c.rule,
        severity: c.severity,
        status: "open",
        title: c.title.slice(0, 200),
        detail: c.detail,
        firstAt: now,
        lastAt: c.at,
        hits: 1,
      })
      .onConflictDoNothing()
      .returning({ id: incidents.id });
    if (inserted.length > 0) {
      result.opened.push(c.key);
      logIncident("열림", c);
    }
  }

  const quiet = new Date(now.getTime() - RULES.resolveAfterMin * MIN);
  const resolved = await db
    .update(incidents)
    .set({ status: "resolved", resolvedAt: now })
    .where(and(eq(incidents.status, "open"), lt(incidents.lastAt, quiet)))
    .returning({ id: incidents.id });
  result.resolved = resolved.length;
  return result;
}

function logIncident(what: string, c: Candidate) {
  // 2단계 전까지는 기록만(shadow): Workers Logs 에서 "[incident]" 로 찾습니다.
  console.log({
    message: `[incident] ${what}`,
    shadow: true,
    key: c.key,
    rule: c.rule,
    severity: c.severity,
    title: c.title,
  });
}

/**
 * 판정 차례를 맡습니다(6.4). 마지막 판정에서 detectEveryMin 이 지났을 때 한 곳만 true 를 받습니다.
 * 행 하나를 조건부로 고치는 쿼리 한 번이라, 여러 isolate 가 동시에 불러도 겹치지 않습니다.
 */
export async function claimDetectRun(db: DbOrTx, now: Date): Promise<boolean> {
  const due = new Date(now.getTime() - RULES.detectEveryMin * MIN);
  const rows = await db
    .insert(observeRuns)
    .values({ job: "detect", at: now })
    .onConflictDoUpdate({
      target: observeRuns.job,
      set: { at: now },
      setWhere: lt(observeRuns.at, due),
    })
    .returning({ job: observeRuns.job });
  return rows.length > 0;
}

/** 하루 한 번: 오래된 지표·오류 묶음·해결된 장애·배포 기록을 지웁니다. */
export async function purgeObservability(db: DbOrTx, now: Date) {
  const before = (days: number) => new Date(now.getTime() - days * DAY);
  const st = await db
    .delete(requestStats)
    .where(lt(requestStats.minute, before(OBS_RETENTION.requestStats)))
    .returning({ m: requestStats.minute });
  const eg = await db
    .delete(errorGroups)
    .where(lt(errorGroups.lastSeenAt, before(OBS_RETENTION.errorGroups)))
    .returning({ f: errorGroups.fingerprint });
  const inc = await db
    .delete(incidents)
    .where(
      and(
        eq(incidents.status, "resolved"),
        lt(incidents.resolvedAt, before(OBS_RETENTION.incidents)),
      ),
    )
    .returning({ id: incidents.id });
  const dp = await db
    .delete(deploys)
    .where(lt(deploys.firstSeenAt, before(OBS_RETENTION.deploys)))
    .returning({ v: deploys.versionId });
  return {
    requestStats: st.length,
    errorGroups: eg.length,
    incidents: inc.length,
    deploys: dp.length,
  };
}
