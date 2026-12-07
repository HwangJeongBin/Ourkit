/**
 * 운영자 알림(신고 등). 지금은 디스코드 웹훅 하나입니다(결정 2026-12-07).
 * 주소는 비밀 값(REPORT_WEBHOOK_URL)으로만 넣고, 없으면 알림 없이 DB 에만 남깁니다.
 */
export interface OpsAlert {
  send(text: string): Promise<void>;
}

/** 디스코드 메시지 한 개의 최대 글자 수 */
const DISCORD_MAX = 2000;

export function discordWebhook(url: string, fetchFn: typeof fetch = fetch): OpsAlert {
  return {
    async send(text) {
      const content = text.length > DISCORD_MAX ? `${text.slice(0, DISCORD_MAX - 1)}…` : text;
      try {
        const res = await fetchFn(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          // 사용자가 쓴 글에 @everyone 등이 있어도 아무도 부르지 않게 합니다.
          body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
        });
        if (!res.ok) console.warn(`[ops-alert] 웹훅 응답 ${res.status}`);
      } catch (e) {
        console.warn("[ops-alert] 웹훅 보내기 실패", e instanceof Error ? e.message : e);
      }
    },
  };
}
