import { describe, expect, it } from "vitest";
import { ENGINE_CONFIG } from "./engines";
import { TEMPLATES } from "./templates";

describe("템플릿", () => {
  it("모든 템플릿 설정이 자기 엔진의 설정 스키마를 통과", () => {
    for (const t of TEMPLATES) {
      const r = ENGINE_CONFIG[t.engine].config.safeParse(t.config);
      expect(r.success, `${t.id}: ${JSON.stringify(r.error?.issues)}`).toBe(true);
    }
  });

  it("id 가 겹치지 않음", () => {
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
  });
});
