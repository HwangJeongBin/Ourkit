import { describe, expect, it } from "vitest";
import { bindingRateLimiter } from "../src/adapters";
import type { Env } from "../src/env";

const now = () => new Date("2026-12-04T00:00:00Z");

function fakeBinding(limit: number) {
  const seen = new Map<string, number>();
  const keys: string[] = [];
  return {
    keys,
    binding: {
      async limit({ key }: { key: string }) {
        keys.push(key);
        const n = (seen.get(key) ?? 0) + 1;
        seen.set(key, n);
        return { success: n <= limit };
      },
    } as RateLimit,
  };
}

describe("Workers 빈도 제한 어댑터", () => {
  it("규칙마다 맞는 바인딩으로 보내고, 결과를 그대로 따름", async () => {
    const join = fakeBinding(2);
    const pw = fakeBinding(100);
    const rl = bindingRateLimiter(
      { RL_JOIN: join.binding, RL_PARTICIPANT_WRITE: pw.binding } as Env,
      now,
    );
    expect(await rl.take("join:a:1.2.3.4", "join")).toBe(true);
    expect(await rl.take("join:a:1.2.3.4", "join")).toBe(true);
    expect(await rl.take("join:a:1.2.3.4", "join")).toBe(false);
    expect(await rl.take("pw:p1", "participantWrite")).toBe(true);
    expect(join.keys).toEqual(["join:a:1.2.3.4", "join:a:1.2.3.4", "join:a:1.2.3.4"]);
    expect(pw.keys).toEqual(["pw:p1"]);
  });

  it("바인딩이 없으면 메모리 토큰 버킷으로 같은 한도를 지킴", async () => {
    const rl = bindingRateLimiter({} as Env, now);
    const results = [];
    for (let i = 0; i < 11; i++) results.push(await rl.take("join:a:ip", "join"));
    expect(results.filter(Boolean)).toHaveLength(10);
    expect(results[10]).toBe(false);
  });
});
