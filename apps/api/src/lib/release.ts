import type { Context } from "hono";
import { matchedRoutes } from "hono/route";

/**
 * 지금 실행 중인 배포 버전(docs/incident-pipeline-design.md 8.1).
 * 배포 스크립트(apps/worker/scripts/deploy.mjs)가 Cloudflare 버전 태그에 git 짧은 sha 를 넣고,
 * Worker 는 version_metadata 바인딩으로 그 태그를 읽습니다. 오류 기록마다 붙여 "어느 커밋에서 났는지"를 잇습니다.
 */
export interface Release {
  /** git 짧은 sha. 커밋 안 된 변경을 담아 배포했으면 끝에 -dirty. 알 수 없으면 "unknown" */
  sha: string;
  /** Cloudflare 버전 id. 되돌릴 때 `wrangler rollback <id>` 에 씁니다. 로컬 개발은 null */
  versionId: string | null;
}

export const UNKNOWN_RELEASE: Release = { sha: "unknown", versionId: null };

const SHA_TAG = /^[0-9a-f]{7,40}(-dirty)?$/;

/** 버전 태그 → Release. 스크립트 없이 손으로 배포해 태그가 비었거나 모양이 다르면 sha 는 unknown 입니다. */
export function releaseFromTag(tag: string | undefined, versionId: string | undefined): Release {
  const t = tag?.trim() ?? "";
  return { sha: SHA_TAG.test(t) ? t : "unknown", versionId: versionId || null };
}

type ErrorInfo = { name: string; message: string; stack?: string } | { value: string };

function errorInfo(err: unknown): ErrorInfo {
  if (err instanceof Error) return { name: err.name, message: err.message, stack: err.stack };
  return { value: String(err) };
}

/**
 * 처리되지 않은 오류를 한 줄의 구조화 로그로 남깁니다. Workers Logs 는 객체 하나로 찍은 로그의
 * 필드(release, where, route …)를 검색할 수 있게 색인하므로, 일감에서 "release:abc1234" 처럼 바로 찾습니다.
 * 사용자 기록 내용·id·IP 는 넣지 않습니다(설계 9장). 경로도 실제 주소 대신 라우트 틀만 씁니다.
 */
export function logUnhandled(
  where: "api" | "cron" | "live",
  release: Release,
  err: unknown,
  extra?: Record<string, string | number | null>,
) {
  console.error({
    message: `[${where}] 처리되지 않은 오류`,
    where,
    release: release.sha,
    versionId: release.versionId,
    ...extra,
    error: errorInfo(err),
  });
}

/**
 * 요청이 향한 라우트 틀(예: /v1/apps/:appId/data/collections/:name). 미들웨어(use, 메서드 ALL)는 빼고
 * 맞은 라우트 가운데 첫 것(실제로 응답하는 것)을 씁니다. 미들웨어에서 오류가 나도 가려던 라우트가 남습니다. 없으면(404) null
 */
export function routeOf(c: Context): string | null {
  try {
    const handlers = matchedRoutes(c).filter((r) => r.method !== "ALL");
    return handlers[0]?.path ?? null;
  } catch {
    return null;
  }
}
