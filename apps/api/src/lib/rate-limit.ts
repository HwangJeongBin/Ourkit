/**
 * 빈도 제한. 규칙은 여기서 정하고, 세는 방법은 런타임마다 다릅니다.
 * - Node(개발·테스트): 아래 메모리 토큰 버킷
 * - Cloudflare Workers: 규칙마다 Rate Limiting 바인딩 하나(같은 limit·period 로 설정)
 * 키에 IP 가 들어가도 세는 데만 쓰고 저장하지 않습니다.
 */
export interface RateRule {
  /** 한 번에 쓸 수 있는 최대 횟수 */
  capacity: number;
  /** capacity 만큼 다시 차는 데 걸리는 시간(ms). Workers 바인딩은 10초나 60초만 됩니다. */
  windowMs: 10_000 | 60_000;
}

export const RATE_RULES = {
  /** 링크 참여(참여자 토큰 발급): 같은 링크·같은 IP 에서 */
  join: { capacity: 10, windowMs: 60_000 },
  /** 링크 참여자 쓰기: 참여자 한 명이 */
  participantWrite: { capacity: 30, windowMs: 60_000 },
  /** 링크 참여자 쓰기: 같은 링크·같은 IP 에서(참여자를 새로 만들어 우회하는 것 방지) */
  ipWrite: { capacity: 120, windowMs: 60_000 },
  /** HTML 앱 비밀 정답 확인: 사람 한 명이 키 하나에(마구 넣어 보기 방지, 설계 4장) */
  secretTry: { capacity: 10, windowMs: 60_000 },
  /** 사진 올리기: 사람 한 명이(설계 11장, KV 하루 쓰기 한도 보호) */
  photoUpload: { capacity: 10, windowMs: 60_000 },
  /** 공개 링크 신고: 같은 링크·같은 IP 에서(신고 도배·자동 닫기 남용 방지) */
  report: { capacity: 3, windowMs: 60_000 },
  /** 사용 기록 묶음: 같은 IP 에서, 그리고 방문 하나가(넘치면 조용히 버림). 화면은 10초마다 보냄 */
  events: { capacity: 60, windowMs: 60_000 },
} satisfies Record<string, RateRule>;

export type RateRuleName = keyof typeof RATE_RULES;

export interface RateLimiter {
  /** 한 번 쓸 수 있으면 true. 다 썼으면 false. */
  take(key: string, rule: RateRuleName): Promise<boolean>;
}

interface Bucket {
  tokens: number;
  at: number;
}

const MAX_BUCKETS = 50_000;

/** 프로세스 하나 안에서만 세는 토큰 버킷. 서버가 여러 대면 대마다 따로 셉니다. */
export function createMemoryRateLimiter(now: () => Date): RateLimiter {
  const buckets = new Map<string, Bucket>();

  return {
    async take(key, name) {
      const rule: RateRule = RATE_RULES[name];
      const t = now().getTime();
      let b = buckets.get(`${name}:${key}`);
      if (!b) {
        if (buckets.size >= MAX_BUCKETS) buckets.clear(); // 메모리 보호. 드물게 한도가 초기화될 뿐
        b = { tokens: rule.capacity, at: t };
        buckets.set(`${name}:${key}`, b);
      } else {
        b.tokens = Math.min(rule.capacity, b.tokens + ((t - b.at) / rule.windowMs) * rule.capacity);
        b.at = t;
      }
      if (b.tokens < 1) return false;
      b.tokens -= 1;
      return true;
    },
  };
}
