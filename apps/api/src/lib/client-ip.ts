import type { Context } from "hono";

/**
 * Node 서버용 클라이언트 IP. 프록시 뒤에서는 지정한 헤더만 믿고, 아니면 소켓 주소를 씁니다.
 * (Cloudflare Workers 는 어댑터에서 cf-connecting-ip 를 씁니다.)
 */
export function nodeClientIp(trustProxyHeader: string | undefined) {
  return (c: Context): string => {
    if (trustProxyHeader) {
      const v = c.req.header(trustProxyHeader);
      if (v) return v.split(",")[0]?.trim() || "unknown";
    }
    const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)
      ?.incoming;
    return incoming?.socket?.remoteAddress ?? "unknown";
  };
}
