import type { TrackedEvent } from "@ourkit/schema";
import { TrackedEvent as TrackedEventSchema } from "@ourkit/schema";
import { describe, expect, it } from "vitest";
import {
  PUSH_VIA_MS,
  RUN_ERRORS_MAX,
  SDK_FAILS_MAX,
  createAppRunLog,
  createPushVia,
  pushKind,
} from "./app-track-core";
import type { TrackContext } from "./track-core";

function setup(templateId: string | null = null) {
  const sent: { ev: TrackedEvent; ctx?: TrackContext }[] = [];
  let t = 100;
  const log = createAppRunLog(
    { track: (ev, ctx) => sent.push({ ev, ctx }), now: () => t },
    { engine: "html", templateId, via: "space" },
  );
  return {
    sent,
    log,
    tick: (ms: number) => {
      t += ms;
    },
  };
}

describe("앱 열기 기록", () => {
  it("다 뜬 때 한 번만, 들어온 뒤 걸린 시간과 템플릿(없으면 user)을 남김", () => {
    const s = setup();
    s.tick(850.4);
    s.log.opened();
    s.tick(5000);
    s.log.opened(); // 표가 만료돼 다시 떠도 한 번
    expect(s.sent).toEqual([
      {
        ev: { name: "app_open", props: { engine: "html", via: "space", load_ms: 850 } },
        ctx: { template: "user" },
      },
    ]);
    const t = setup("couple-questions");
    t.log.opened();
    expect(t.sent[0]?.ctx).toEqual({ template: "couple-questions" });
  });

  it("실행 오류: 같은 오류는 한 번, 콘솔 글은 빼고, 사용자 글은 서명에서 지움, 최대 개수까지", () => {
    const s = setup();
    s.log.runError("console", "그냥 찍은 글");
    s.log.runError("error", "Cannot read properties of undefined (reading 'name')");
    s.log.runError("error", "Cannot read properties of undefined (reading 'title')");
    expect(s.sent).toHaveLength(1);
    const ev = s.sent[0]?.ev;
    expect(ev?.name).toBe("app_run_error");
    expect(JSON.stringify(ev)).not.toContain("name')");
    for (let i = 0; i < 20; i++)
      s.log.runError("resource", `img${"x".repeat(i)}.png 를 못 읽음 ${i}`);
    expect(s.sent.length).toBeLessThanOrEqual(RUN_ERRORS_MAX);
  });

  it("연결 다리 실패: 이상한 함수 이름·코드는 바꿔 남기고, 같은 실패는 한 번", () => {
    const s = setup();
    s.log.sdkFail("collection.add", "forbidden");
    s.log.sdkFail("collection.add", "forbidden");
    s.log.sdkFail("<script>alert(1)</script>", "Weird Code!");
    expect(s.sent.map((x) => x.ev)).toEqual([
      { name: "sdk_fail", props: { method: "collection.add", code: "forbidden" } },
      { name: "sdk_fail", props: { method: "unknown", code: "error" } },
    ]);
    for (let i = 0; i < 30; i++) s.log.sdkFail(`m${String.fromCharCode(97 + (i % 26))}`, `c${i}`);
    expect(s.sent.length).toBe(SDK_FAILS_MAX);
  });

  it("남기는 기록은 모두 공통 목록(zod)을 통과", () => {
    const s = setup("x");
    s.log.opened();
    s.log.runError("rejection", "boom 123");
    s.log.sdkFail("storage.set", "too_large");
    for (const { ev } of s.sent) expect(TrackedEventSchema.safeParse(ev).success).toBe(true);
  });
});

describe("알림으로 들어옴", () => {
  it("종류는 알림에 실린 값, 없으면 경로로 짐작", () => {
    expect(pushKind("/a/1", "added")).toBe("added");
    expect(pushKind("/a/1", undefined)).toBe("app");
    expect(pushKind("/s/1", 3)).toBe("member");
    expect(pushKind("/", "Bad Kind")).toBe("other");
  });

  it("누른 경로를 잠깐만 기억(같은 경로, 정한 시간 안)", () => {
    let t = 0;
    const v = createPushVia(() => t);
    expect(v.was("/a/1")).toBe(false);
    v.note("/a/1");
    t = 1000;
    expect(v.was("/a/1")).toBe(true);
    expect(v.was("/a/1")).toBe(true); // StrictMode 가 두 번 물어도 같은 답
    expect(v.was("/a/2")).toBe(false);
    t = PUSH_VIA_MS + 1;
    expect(v.was("/a/1")).toBe(false);
  });
});
