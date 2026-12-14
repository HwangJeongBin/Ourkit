import { TEMPLATES, findTemplate, storeItemIdOf, toTemplateSummary } from "@ourkit/schema";
import { HTML_TEMPLATES } from "@ourkit/schema/html-templates";
import { Hono } from "hono";
import { errors } from "../lib/http";
import { findOpenLink } from "../services/app-access";
import { linkPreviewOf } from "../services/link-preview";
import { getPublicPage } from "../services/space-page";
import { getPublicTemplate, listPublicItems } from "../services/store";
import { templateUses } from "../services/template-uses";
import type { AppEnv, Deps } from "../types";

/** 로그인 없이 읽는 공개 정보: 템플릿 목록, 공유 링크 미리보기(OG), 공개 공간 페이지. */
export function publicRoutes(deps: Deps) {
  const r = new Hono<AppEnv>();

  /** 스토어 목록: 기본 앱 + 운영자가 승인한 사용자 앱(u-…), 만든 앱 수(uses) */
  r.get("/templates", async (c) => {
    const uses = await templateUses(c.var.db);
    const users = await listPublicItems(c.var.db, deps.config.apiOrigin, uses);
    return c.json({
      templates: [
        ...TEMPLATES.map((t) => ({ ...toTemplateSummary(t), uses: uses.get(t.id) ?? 0 })),
        ...users,
      ],
    });
  });
  r.get("/templates/:id", async (c) => {
    const id = c.req.param("id");
    const itemId = storeItemIdOf(id);
    if (itemId) {
      // 내리거나 숨기면 바로 닫히도록 짧게만 둡니다.
      c.header("cache-control", "no-store");
      return c.json(await getPublicTemplate(c.var.db, itemId, deps.config.apiOrigin));
    }
    const t = findTemplate(id);
    if (!t) throw errors.notFound();
    // HTML 템플릿은 코드를 함께 줍니다(미리보기용). 앱을 만들 때는 서버가 같은 코드를 씁니다.
    const html = t.engine === "html" ? HTML_TEMPLATES[t.id] : undefined;
    return c.json(html === undefined ? t : { ...t, html });
  });

  /** 웹 서버가 /l/{token} 페이지의 OG 태그를 만들 때 호출. 제목·안내 문구·이모지만 돌려줍니다. */
  r.get("/public/l/:token/preview", async (c) => {
    const { app } = await findOpenLink(c.var.db, c.req.param("token"));
    c.header("cache-control", "public, max-age=60");
    return c.json(linkPreviewOf(app));
  });

  /** 공개 공간 대표 페이지(/p/{token}). 웹 화면과 OG 태그가 함께 씁니다. */
  r.get("/public/p/:token", async (c) => {
    const page = await getPublicPage(c.var.db, c.req.param("token"), deps.config, deps.now());
    // 소유자가 끄거나 주소를 바꾸면 바로 닫히도록 브라우저에 남기지 않습니다.
    c.header("cache-control", "no-store");
    return c.json(page);
  });

  return r;
}
