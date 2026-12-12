import { describe, expect, it } from "vitest";
import {
  QUEUE_MAX,
  type SentBatch,
  apiRoute,
  createScreenTracker,
  createTracker,
  screenName,
} from "./track-core";

function setup(enabled = true) {
  const sent: { batch: SentBatch; keepalive: boolean }[] = [];
  let t = 1000;
  let on = enabled;
  const tracker = createTracker({
    send: async (batch, keepalive) => {
      sent.push({ batch, keepalive });
    },
    now: () => t,
    enabled: () => on,
    visitId: "visit_test01",
    platform: "web",
    appVer: "abc1234",
  });
  return {
    tracker,
    sent,
    advance: (ms: number) => {
      t += ms;
    },
    now: () => t,
    setOn: (v: boolean) => {
      on = v;
    },
  };
}

describe("사용 기록 모으기", () => {
  it("모았다가 50개씩 나눠 보내고, 지난 시간(ago)을 붙임", () => {
    const { tracker, sent, advance } = setup();
    tracker.track({ name: "space_create_start", props: {} }, { spaceKind: "couple" });
    advance(3000);
    for (let i = 0; i < 59; i++) tracker.track({ name: "make_step", props: { step: 1 } });
    tracker.flush();
    expect(sent.map((s) => s.batch.events.length)).toEqual([50, 10]);
    expect(sent[0]?.batch).toMatchObject({
      visitId: "visit_test01",
      platform: "web",
      appVer: "abc1234",
    });
    expect(sent[0]?.batch.events[0]).toEqual({
      name: "space_create_start",
      props: {},
      ago: 3000,
      spaceKind: "couple",
    });
    expect(tracker.pending()).toBe(0);
  });

  it("끄면 모으지도 보내지도 않음", () => {
    const { tracker, sent, setOn } = setup();
    tracker.track({ name: "space_create_start", props: {} });
    setOn(false);
    tracker.track({ name: "space_create_start", props: {} });
    tracker.flush();
    expect(sent).toHaveLength(0);
    expect(tracker.pending()).toBe(0);
  });

  it("너무 많이 쌓이면 오래된 것부터 버림", () => {
    const { tracker } = setup();
    for (let i = 0; i < QUEUE_MAX + 30; i++)
      tracker.track({ name: "make_step", props: { step: 1 } });
    expect(tracker.pending()).toBe(QUEUE_MAX);
  });
});

describe("화면 들어옴·나감", () => {
  it("이동하면 앞 화면 나감(머문 시간)과 새 화면 들어옴, 숨기면 바로 보냄", () => {
    const { tracker, sent, advance, now } = setup();
    const screens = createScreenTracker(tracker, now);
    screens.enter("home");
    advance(5000);
    screens.enter("space");
    screens.enter("space"); // 같은 화면이면 다시 세지 않음
    advance(2000);
    screens.hidden();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.keepalive).toBe(true);
    expect(sent[0]?.batch.events.map((e) => [e.name, e.props])).toEqual([
      ["screen_view", { screen: "home" }],
      ["screen_leave", { screen: "home", ms: 5000, how: "nav" }],
      ["screen_view", { screen: "space", from: "home" }],
      ["screen_leave", { screen: "space", ms: 2000, how: "hidden" }],
    ]);

    // 돌아오면 다시 들어옴, 숨긴 뒤 닫으면 나감을 두 번 남기지 않음
    screens.visible();
    advance(1000);
    screens.closing();
    screens.closing();
    expect(sent[1]?.batch.events.map((e) => [e.name, e.props])).toEqual([
      ["screen_view", { screen: "space" }],
      ["screen_leave", { screen: "space", ms: 1000, how: "close" }],
    ]);
    expect(sent).toHaveLength(2);
  });
});

describe("기록용 이름", () => {
  it("화면 이름은 snake_case", () => {
    expect(screenName("publicPage")).toBe("public_page");
    expect(screenName("home")).toBe("home");
  });

  it("요청 경로에서 id·토큰·저장 키를 지움", () => {
    expect(apiRoute("/apps/0b7c5f3e-1d2a-4b6c-8e9f-0a1b2c3d4e5f/kv/me/score?x=1")).toBe(
      "/apps/:id/kv/me/:k",
    );
    expect(apiRoute("/apps/0b7c5f3e-1d2a-4b6c-8e9f-0a1b2c3d4e5f/collections/우리일기")).toBe(
      "/apps/:id/collections/:k",
    );
    expect(apiRoute("/link/AbCdEfGhIjKlMnOpQrStUv/join")).toBe("/link/:id/join");
    expect(apiRoute("/public/p/AbCdEfGhIjKlMnOpQrStUv")).toBe("/public/p/:id");
    expect(apiRoute("/spaces/Weird_Name")).toBe("/spaces/:x");
    expect(apiRoute("/me")).toBe("/me");
  });
});
