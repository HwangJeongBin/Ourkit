import type { AppRecord } from "@ourkit/schema";
import { describe, expect, it } from "vitest";
import { accessFor } from "./access";
import type { Viewer } from "./types";

const rec = (mine: boolean) => ({ mine }) as AppRecord;
const member: Viewer = { kind: "member", canManage: false, visibility: null, level: null };
const guest = (level: Viewer["level"], visibility: Viewer["visibility"] = "group"): Viewer => ({
  kind: "participant",
  canManage: false,
  visibility,
  level,
});

describe("화면 권한(엔진 매니페스트)", () => {
  it("체크리스트: 멤버는 모두, 링크 참여자는 단계에 따라", () => {
    const m = accessFor("checklist", "items", member);
    expect([m.canAdd, m.canUpdate(rec(false), "text"), m.canDelete(rec(false))]).toEqual([
      true,
      true,
      true,
    ]);

    const view = accessFor("checklist", "items", guest("view"));
    expect([view.canAdd, view.canUpdate(rec(false), "done"), view.canDelete(rec(true))]).toEqual([
      false,
      false,
      false,
    ]);

    const check = accessFor("checklist", "items", guest("check"));
    expect(check.canAdd).toBe(false);
    expect(check.canUpdate(rec(false), "done")).toBe(true);
    expect(check.canUpdate(rec(false), "text")).toBe(false);

    const add = accessFor("checklist", "items", guest("check_add"));
    expect(add.canAdd).toBe(true);
    expect(add.canUpdate(rec(true), "text")).toBe(true);
    expect(add.canDelete(rec(true))).toBe(true);
    expect(add.canDelete(rec(false))).toBe(false);
    // 공개 범위와 상관없이 모두 보임
    expect(add.seesOnlyOwn).toBe(false);
  });

  it("메시지·퀴즈: 링크 참여자는 공개 범위에 따라 남의 것을 봄, 관리자는 모두 지움", () => {
    expect(accessFor("message", "messages", guest(null, "group")).seesOnlyOwn).toBe(true);
    expect(accessFor("message", "messages", guest(null, "public")).seesOnlyOwn).toBe(false);
    expect(accessFor("quiz", "submissions", member).canDelete(rec(true))).toBe(false);
    expect(
      accessFor("quiz", "submissions", { ...member, canManage: true }).canDelete(rec(false)),
    ).toBe(true);
  });
});
