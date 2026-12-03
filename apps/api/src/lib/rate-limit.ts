/**
 * 메모리 토큰 버킷. 서버 1대 기준이며, 여러 대가 되면 Postgres/Redis 로 옮깁니다.
 * 키에 IP 가 들어가도 메모리에만 두고 저장하지 않습니다.
 */
export interface RateRule {
  /** 한 번에 쓸 수 있는 최대 횟수 */
  capacity: number;
  /** capacity 만큼 다시 차는 데 걸리는 시간(ms) */
  windowMs: number;
}

export const RATE_RULES = {
  /** 링크 참여(참여자 토큰 발급): 같은 링크·같은 IP 에서 */
  join: { capacity: 10, windowMs: 60_000 },
  /** 링크 참여자 쓰기: 참여자 한 명이 */
  participantWrite: { capacity: 30, windowMs: 60_000 },
  /** 링크 참여자 쓰기: 같은 링크·같은 IP 에서(참여자를 새로 만들어 우회하는 것 방지) */
  ipWrite: { capacity: 120, windowMs: 60_000 },
} satisfies Record<string, RateRule>;

interface Bucket {
  tokens: number;
  at: number;
}

export interface RateLimiter {
  /** 한 번 쓸 수 있으면 true. 다 썼으면 false. */
  take(key: string, rule: RateRule): boolean;
}

const MAX_BUCKETS = 50_000;

export function createRateLimiter(now: () => Date): RateLimiter {
  const buckets = new Map<string, Bucket>();

  function refill(b: Bucket, rule: RateRule, t: number) {
    const add = ((t - b.at) / rule.windowMs) * rule.capacity;
    b.tokens = Math.min(rule.capacity, b.tokens + add);
    b.at = t;
  }

  return {
    take(key, rule) {
      const t = now().getTime();
      let b = buckets.get(key);
      if (!b) {
        if (buckets.size >= MAX_BUCKETS) buckets.clear(); // 메모리 보호. 드물게 한도가 초기화될 뿐
        b = { tokens: rule.capacity, at: t };
        buckets.set(key, b);
      } else {
        refill(b, rule, t);
      }
      if (b.tokens < 1) return false;
      b.tokens -= 1;
      return true;
    },
  };
}
