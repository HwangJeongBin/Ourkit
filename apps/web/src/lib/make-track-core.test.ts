import type { TrackedEvent } from "@ourkit/schema";
import { TrackedEvent as TrackedEventSchema } from "@ourkit/schema";
import { describe, expect, it } from "vitest";
import {
  ASKED_KEY,
  ASK_GAP_MS,
  ASK_KEY,
  type KeyValueStore,
  PENDING_KEY,
  RESUME_MS,
  answerExitReason,
  createMakeSession,
  sendStaleMakeExit,
  shouldAskExitReason,
} from "./make-track-core";

function memStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

function setup(store = memStore(), start = 1_000_000) {
  const sent: { ev: TrackedEvent; ago: number }[] = [];
  let t = start;
  let flushes = 0;
  const deps = {
    track: (ev: TrackedEvent, _kind: unknown, ago = 0) => {
      // 목록에 맞는 모양인지 늘 확인
      expect(TrackedEventSchema.safeParse(ev).success).toBe(true);
      sent.push({ ev, ago });
    },
    flush: () => {
      flushes += 1;
    },
    now: () => t,
    store,
  };
  return {
    deps,
    store,
    sent,
    names: () => sent.map((s) => s.ev.name),
    last: (name: string) => [...sent].reverse().find((s) => s.ev.name === name),
    tick: (ms: number) => {
      t += ms;
    },
    flushes: () => flushes,
  };
}

describe("AI로 만들기 기록", () => {
  it("처음 닿은 단계만 남기고, 나가면 그때 단계·검사 항목·오류를 남김", () => {
    const h = setup();
    const s = createMakeSession(h.deps, "sp1", "couple");
    s.step(1);
    s.step(2);
    s.step(1); // 설명을 고쳐 다시 ①로
    s.step(2);
    s.hasCode(false);
    s.check("warn", ["local_only"]);
    s.check("warn", ["local_only"]); // 같은 결과는 한 번만
    s.previewError("error", "Cannot read properties of undefined (reading 'name')");
    s.previewError("error", "Cannot read properties of undefined (reading 'age')"); // 같은 서명
    s.previewError("console", "hello");
    h.tick(5000);
    s.leave();
    s.leave();
    expect(h.names()).toEqual([
      "make_step",
      "make_step",
      "make_check",
      "make_preview_error",
      "make_exit",
    ]);
    expect(h.last("make_exit")?.ev.props).toEqual({
      last_step: 2,
      last_issues: ["local_only"],
      last_error_sig: "Cannot read properties of undefined (reading '…')",
      ms: 5000,
      had_code: false,
    });
    expect(h.flushes()).toBe(1);
    expect(h.store.data.get(ASK_KEY)).toBe("1");
  });

  it("올리면 나가도 make_exit 을 남기지 않고, 고친 횟수와 걸린 시간을 남김", () => {
    const h = setup();
    const s = createMakeSession(h.deps, "sp1");
    s.fixCopy();
    s.fixCopy(["run_error"]);
    h.tick(60_000);
    s.upload(false, "rate_limited");
    s.upload(true);
    s.leave();
    expect(h.names()).toEqual(["make_fix_copy", "make_fix_copy", "make_upload", "make_upload"]);
    expect(h.sent[1]?.ev.props).toEqual({ issues: ["run_error"], round: 2 });
    expect(h.last("make_upload")?.ev.props).toEqual({ ok: true, rounds: 2, total_ms: 60_000 });
    expect(h.sent[2]?.ev.props).toMatchObject({ ok: false, code: "rate_limited" });
  });

  it("세 번째 고치기 복사에서 한 번만 코드를 보내 달라고 묻고, 답과 보낸 결과를 남김", () => {
    const store = memStore();
    const h = setup(store);
    const s = createMakeSession(h.deps, "sp1");
    expect(s.fixCopy()).toBe(false);
    expect(s.fixCopy()).toBe(false);
    expect(s.fixCopy()).toBe(true);
    expect(s.rounds).toBe(3);
    expect(h.last("error_report_ask")?.ev.props).toEqual({ action: "shown" });
    s.reportAsk("send");
    s.reported("repeat", true);
    expect(h.last("error_report_ask")?.ev.props).toEqual({ action: "send" });
    expect(h.last("error_report")?.ev.props).toEqual({ where: "repeat", ok: true });
    // AI에 다녀오는 사이 새로 불러와져도 다시 묻지 않음
    s.hidden();
    const b = setup(store, 1_000_000 + 60_000);
    const s2 = createMakeSession(b.deps, "sp1");
    expect(s2.fixCopy()).toBe(false);
    expect(b.names()).toEqual(["make_fix_copy"]);
  });

  it("AI에 다녀오면 다녀온 시간, 숨긴 동안만 상태를 저장", () => {
    const h = setup();
    const s = createMakeSession(h.deps, "sp1");
    s.aiOpen("ChatGPT");
    s.hidden();
    expect(h.store.data.has(PENDING_KEY)).toBe(true);
    h.tick(90_000);
    s.visible();
    expect(h.store.data.has(PENDING_KEY)).toBe(false);
    expect(h.last("make_ai_open")?.ev.props).toEqual({ ai: "chatgpt" });
    expect(h.last("make_return")?.ev.props).toEqual({ away_ms: 90_000 });
  });

  it("숨긴 사이 탭이 새로 불러와지면 30분 안에 같은 공간이면 이어 감", () => {
    const store = memStore();
    const a = setup(store);
    const s1 = createMakeSession(a.deps, "sp1");
    s1.step(1);
    s1.step(2);
    s1.fixCopy();
    s1.hidden();

    const b = setup(store, 1_000_000 + 60_000);
    const s2 = createMakeSession(b.deps, "sp1");
    s2.step(2); // 이미 닿은 단계라 다시 남기지 않음
    s2.step(3);
    s2.fixCopy();
    expect(b.names()).toEqual(["make_step", "make_fix_copy"]);
    expect(b.last("make_fix_copy")?.ev.props).toMatchObject({ round: 2 });
  });

  it("숨긴 채 끝나 버린 만들기는 다음에 앱을 열 때(30분 뒤) 나간 것으로 남김", () => {
    const store = memStore();
    const a = setup(store);
    const s1 = createMakeSession(a.deps, "sp1");
    s1.step(3);
    s1.hasCode(true);
    a.tick(10_000);
    s1.hidden();

    // 10분 뒤에 열면 아직 돌아올 수 있어 그대로 둠
    const b = setup(store, 1_010_000 + 10 * 60_000);
    sendStaleMakeExit(b.deps);
    expect(b.sent).toEqual([]);

    const c = setup(store, 1_010_000 + RESUME_MS);
    sendStaleMakeExit(c.deps);
    expect(c.names()).toEqual(["make_exit"]);
    expect(c.sent[0]?.ago).toBe(RESUME_MS);
    expect(c.sent[0]?.ev.props).toMatchObject({ last_step: 3, ms: 10_000, had_code: true });
    expect(store.data.has(PENDING_KEY)).toBe(false);
    expect(store.data.get(ASK_KEY)).toBe("1");
  });

  it("다른 공간에서 만들기를 열면 지난 것은 나간 것으로 남김", () => {
    const store = memStore();
    createMakeSession(setup(store).deps, "sp1").hidden();
    const b = setup(store, 1_000_000 + 1000);
    createMakeSession(b.deps, "sp2");
    expect(b.names()).toEqual(["make_exit"]);
  });

  it("'어디서 막혔나요?'는 나간 적이 있을 때, 7일에 한 번만", () => {
    const h = setup();
    expect(shouldAskExitReason(h.deps)).toBe(false);
    h.store.setItem(ASK_KEY, "1");
    expect(shouldAskExitReason(h.deps)).toBe(true);
    answerExitReason(h.deps, "error_stuck");
    expect(h.last("make_exit_reason")?.ev.props).toEqual({ reason: "error_stuck" });
    expect(h.store.data.get(ASKED_KEY)).toBe(String(1_000_000));

    // 하루 뒤 또 나갔다 와도 묻지 않고, 표시도 지움
    h.store.setItem(ASK_KEY, "1");
    h.tick(24 * 60 * 60 * 1000);
    expect(shouldAskExitReason(h.deps)).toBe(false);
    expect(h.store.data.has(ASK_KEY)).toBe(false);

    h.store.setItem(ASK_KEY, "1");
    h.tick(ASK_GAP_MS);
    expect(shouldAskExitReason(h.deps)).toBe(true);
  });

  it("저장 공간이 없어도(기록 끔) 동작함", () => {
    const h = setup();
    const s = createMakeSession({ ...h.deps, store: null }, "sp1");
    s.hidden();
    s.leave();
    expect(shouldAskExitReason({ now: h.deps.now, store: null })).toBe(false);
    expect(h.names()).toEqual(["make_exit"]);
  });
});
