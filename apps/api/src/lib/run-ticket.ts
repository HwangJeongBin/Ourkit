import { createHmac, timingSafeEqual } from "node:crypto";
import { RUN_TICKET_PATTERN } from "@ourkit/schema";

/**
 * HTML 앱 실행 표(설계 3.1). DB 에 저장하지 않고 HMAC-SHA256 으로 서명합니다.
 * 표가 주는 권한은 "그 버전의 HTML 읽기"뿐이고, 쓸 때마다 서버가 접근 권한을 다시 확인합니다.
 */
export interface RunTicketClaims {
  appId: string;
  spaceId: string;
  versionId: string;
  /** 보는 사람. 링크 참여자(participant)는 템플릿 앱(2-7)에서 더합니다. */
  viewer: { kind: "member"; userId: string };
  /** 만료 시각(ms) */
  exp: number;
}

interface Wire {
  a: string;
  s: string;
  v: string;
  u: string;
  e: number;
}

const sign = (secret: string, body: string) =>
  createHmac("sha256", secret).update(`ourkit.run.v1.${body}`).digest("base64url");

export function signRunTicket(secret: string, c: RunTicketClaims): string {
  const wire: Wire = { a: c.appId, s: c.spaceId, v: c.versionId, u: c.viewer.userId, e: c.exp };
  const body = Buffer.from(JSON.stringify(wire)).toString("base64url");
  return `${body}.${sign(secret, body)}`;
}

/** 서명이 맞고 만료 전이면 내용을, 아니면 null 을 돌려줍니다(이유는 구분하지 않음). */
export function verifyRunTicket(secret: string, ticket: string, now: Date): RunTicketClaims | null {
  if (!RUN_TICKET_PATTERN.test(ticket)) return null;
  const [body = "", mac = ""] = ticket.split(".");
  const expected = Buffer.from(sign(secret, body));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  let w: Partial<Wire>;
  try {
    w = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (
    typeof w.a !== "string" ||
    typeof w.s !== "string" ||
    typeof w.v !== "string" ||
    typeof w.u !== "string" ||
    typeof w.e !== "number" ||
    w.e <= now.getTime()
  ) {
    return null;
  }
  return {
    appId: w.a,
    spaceId: w.s,
    versionId: w.v,
    viewer: { kind: "member", userId: w.u },
    exp: w.e,
  };
}
