import { type AppRecord, type CollectionAccess, ENGINES, type EngineId } from "@ourkit/schema";
import type { Viewer } from "./types";

/**
 * 버튼을 보일지 정하는 권한 계산. 서버(apps/api)와 같은 엔진 매니페스트를 씁니다.
 * 실제 허용 여부는 서버가 매 요청마다 다시 확인합니다.
 */
export function accessFor(engine: EngineId, collection: string, viewer: Viewer) {
  const m = ENGINES[engine].collections[collection];
  if (!m) throw new Error(`없는 컬렉션: ${engine}/${collection}`);
  const a: CollectionAccess =
    viewer.kind === "participant" ? m.link(viewer.level ?? "view") : m.member;
  return {
    canAdd: a.add,
    /** 이 기록의 이 필드를 바꿀 수 있는지 */
    canUpdate(r: AppRecord, field: string) {
      if (a.update === "own") return r.mine;
      if (a.update !== "any") return false;
      return r.mine || !a.updateOthersFields || a.updateOthersFields.includes(field);
    },
    /** 만든 사람·편집자는 모든 기록을 지울 수 있습니다. */
    canDelete(r: AppRecord) {
      if (viewer.canManage || a.delete === "any") return true;
      return a.delete === "own" && r.mine;
    },
    /** 다른 사람 기록이 안 보이는 상태('그룹에서만 보기' 링크 참여자) */
    seesOnlyOwn: a.read === "own" || (a.read === "visibility" && viewer.visibility !== "public"),
  };
}
