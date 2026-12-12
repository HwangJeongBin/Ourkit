import type { EventBatchResult } from "@ourkit/schema";
import { Hono } from "hono";
import { errors } from "../lib/http";
import { recordEvents } from "../services/events";
import type { AppEnv, Deps } from "../types";

/** 묶음 하나의 최대 크기(기록 50개 × 1KB 에 여유) */
const BODY_MAX_BYTES = 64 * 1024;

/**
 * 사용 기록 받기(설계 docs/usage-logging-design.md 3장).
 * 화면을 떠날 때 sendBeacon 으로도 보내므로 본문 종류(content-type)는 보지 않고 JSON 으로 읽습니다.
 * 로그인하지 않아도 받고, 로그인했으면 사용자 id 를 붙입니다. 한도를 넘으면 조용히 버립니다(202).
 */
export function eventRoutes(deps: Deps) {
  const r = new Hono<AppEnv>();

  r.post("/events", async (c) => {
    const text = await c.req.text();
    if (new TextEncoder().encode(text).length > BODY_MAX_BYTES) throw errors.tooLarge();
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw errors.badRequest("JSON 본문이 필요합니다.");
    }
    const visitId =
      typeof body === "object" && body && "visitId" in body ? String(body.visitId) : "";
    const allowed =
      (await deps.rateLimiter.take(`ip:${deps.clientIp(c)}`, "events")) &&
      (await deps.rateLimiter.take(`v:${visitId.slice(0, 32)}`, "events"));
    const count =
      typeof body === "object" && body && "events" in body && Array.isArray(body.events)
        ? body.events.length
        : 0;
    if (!allowed) return c.json<EventBatchResult>({ accepted: 0, dropped: count }, 202);
    const out = await recordEvents(c.var.db, {
      body,
      userId: c.var.auth?.userId ?? null,
      now: deps.now(),
    });
    return c.json<EventBatchResult>(out, 202);
  });

  return r;
}
