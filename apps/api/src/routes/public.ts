import {
  ENGINE_CONFIG,
  type EngineId,
  TEMPLATES,
  findTemplate,
  toTemplateSummary,
} from "@ourkit/schema";
import { HTML_TEMPLATES } from "@ourkit/schema/html-templates";
import { Hono } from "hono";
import { errors } from "../lib/http";
import { findOpenLink } from "../services/app-access";
import type { AppEnv, Deps } from "../types";

const DEFAULT_DESCRIPTION: Record<EngineId, string> = {
  qna: "질문에 답해 주세요!",
  checklist: "함께 체크해요.",
  quiz: "나를 얼마나 알까? 퀴즈를 풀어 보세요.",
  message: "마음을 담아 한마디 남겨 주세요.",
  html: "함께 쓰는 우리만의 앱이에요.",
};

/** 로그인 없이 읽는 공개 정보: 템플릿 목록과 공유 링크 미리보기(OG). */
export function publicRoutes(deps: Deps) {
  const r = new Hono<AppEnv>();

  r.get("/templates", (c) => c.json({ templates: TEMPLATES.map(toTemplateSummary) }));
  r.get("/templates/:id", (c) => {
    const t = findTemplate(c.req.param("id"));
    if (!t) throw errors.notFound();
    // HTML 템플릿은 코드를 함께 줍니다(미리보기용). 앱을 만들 때는 서버가 같은 코드를 씁니다.
    const html = t.engine === "html" ? HTML_TEMPLATES[t.id] : undefined;
    return c.json(html === undefined ? t : { ...t, html });
  });

  /** 웹 서버가 /l/{token} 페이지의 OG 태그를 만들 때 호출. 제목·안내 문구·이모지만 돌려줍니다. */
  r.get("/public/l/:token/preview", async (c) => {
    const { app } = await findOpenLink(c.var.db, c.req.param("token"));
    const parsed = ENGINE_CONFIG[app.engine].config.safeParse(app.config);
    const config = (parsed.success ? parsed.data : {}) as {
      intro?: string;
      source?: string;
      theme?: { emoji?: string; preset?: string };
    };
    // 기본 템플릿 HTML 앱은 템플릿 소개 문구를 씁니다.
    const tpl = config.source?.startsWith("template:")
      ? findTemplate(config.source.slice("template:".length))
      : undefined;
    c.header("cache-control", "public, max-age=60");
    return c.json({
      title: app.title,
      description: config.intro?.trim() || tpl?.description || DEFAULT_DESCRIPTION[app.engine],
      emoji: config.theme?.emoji ?? "✨",
      engine: app.engine,
      theme: config.theme?.preset ?? "cream",
    });
  });

  return r;
}
