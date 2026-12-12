import { FeedbackInput, type FeedbackReplyList } from "@ourkit/schema";
import { Hono } from "hono";
import { requireUser } from "../auth/middleware";
import { errors, parseJson } from "../lib/http";
import { inBackground } from "../lib/live";
import { isUuid } from "../lib/tokens";
import {
  createFeedback,
  feedbackAlertText,
  listRepliesUnseen,
  markReplySeen,
} from "../services/feedback";
import type { AppEnv, Deps } from "../types";

/**
 * 의견 보내기·템플릿 요청(4+1). 로그인한 사람만 보냅니다.
 * 받으면 운영자 알림(디스코드)에 알리고, 운영자가 답하면(mod reply) 다음 방문 때 홈에서 보여 줍니다.
 */
export function feedbackRoutes(deps: Deps) {
  const r = new Hono<AppEnv>();

  r.post("/feedback", async (c) => {
    const { userId } = requireUser(c);
    const input = await parseJson(c, FeedbackInput);
    const out = await createFeedback(c.var.db, userId, input, deps.now());
    console.log(`[feedback] 받음(${input.kind})`);
    if (deps.opsAlert) inBackground(c, deps.opsAlert.send(feedbackAlertText({ ...out, ...input })));
    return c.json(out, 201);
  });

  r.get("/me/feedback/replies", async (c) => {
    const { userId } = requireUser(c);
    return c.json<FeedbackReplyList>({ items: await listRepliesUnseen(c.var.db, userId) });
  });

  r.post("/me/feedback/:id/seen", async (c) => {
    const { userId } = requireUser(c);
    const id = c.req.param("id");
    if (!isUuid(id)) throw errors.notFound();
    await markReplySeen(c.var.db, userId, id, deps.now());
    return c.json({ ok: true as const });
  });

  return r;
}
