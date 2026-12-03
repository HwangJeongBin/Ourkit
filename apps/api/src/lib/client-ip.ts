import type { Context } from "hono";
import type { Config } from "../config";

/**
 * 빈도 제한용 클라이언트 IP. 프록시 뒤(Fly.io 등)에서는 설정한 헤더만 믿습니다.
 * 저장하지 않고 메모리 버킷 키로만 씁니다.
 */
export function clientIp(c: Context, config: Config): string {
  if (config.trustProxyHeader) {
    const v = c.req.header(config.trustProxyHeader);
    if (v) return v.split(",")[0]?.trim() || "unknown";
  }
  const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)
    ?.incoming;
  return incoming?.socket?.remoteAddress ?? "unknown";
}
