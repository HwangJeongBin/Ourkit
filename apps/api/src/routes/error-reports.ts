import {
  ErrorReportComment,
  ErrorReportInput,
  type FixedErrorReportList,
  utf8Bytes,
} from "@ourkit/schema";
import { Hono } from "hono";
import { requireUser } from "../auth/middleware";
import { errors, parseJson } from "../lib/http";
import { inBackground } from "../lib/live";
import { isUuid } from "../lib/tokens";
import {
  addComment,
  createErrorReport,
  errorReportAlertText,
  listFixedUnseen,
  markSeen,
} from "../services/error-reports";
import type { AppEnv, Deps } from "../types";

/**
 * Ourkit에 오류 알리기(설계 docs/usage-logging-design.md 12장). 로그인한 사람만, 그 공간 멤버만 보냅니다.
 * 받으면 운영자 알림(디스코드)에 짧게 알리고(코드는 싣지 않음), 고친 뒤에는 다음 방문 때 알려 드립니다.
 */
export function errorReportRoutes(deps: Deps) {
  const r = new Hono<AppEnv>();

  r.post("/error-reports", async (c) => {
    const { userId } = requireUser(c);
    const input = await parseJson(c, ErrorReportInput);
    const out = await createErrorReport(c.var.db, userId, input, deps.now());
    console.log(`[error-report] 받음(${input.where})`);
    if (deps.opsAlert) {
      const text = errorReportAlertText({
        ...out,
        ...input,
        htmlBytes: input.html ? utf8Bytes(input.html) : 0,
      });
      inBackground(c, deps.opsAlert.send(text));
    }
    return c.json(out, 201);
  });

  // 보낸 뒤 덧붙이는 한 줄(ask). 운영자 알림에도 짧게 알립니다.
  r.post("/me/error-reports/:id/comment", async (c) => {
    const { userId } = requireUser(c);
    const id = c.req.param("id");
    if (!isUuid(id)) throw errors.notFound();
    const { text } = await parseJson(c, ErrorReportComment);
    await addComment(c.var.db, userId, id, text);
    if (deps.opsAlert)
      inBackground(c, deps.opsAlert.send(`💬 오류 알림에 덧붙임: ${text.slice(0, 200)}\n${id}`));
    return c.json({ ok: true as const });
  });

  r.get("/me/error-reports/fixed", async (c) => {
    const { userId } = requireUser(c);
    return c.json<FixedErrorReportList>({ items: await listFixedUnseen(c.var.db, userId) });
  });

  r.post("/me/error-reports/:id/seen", async (c) => {
    const { userId } = requireUser(c);
    const id = c.req.param("id");
    if (!isUuid(id)) throw errors.notFound();
    await markSeen(c.var.db, userId, id, deps.now());
    return c.json({ ok: true as const });
  });

  return r;
}
