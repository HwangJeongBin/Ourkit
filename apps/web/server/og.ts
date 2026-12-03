/** OG(링크 미리보기) 메타 태그를 index.html 에 넣습니다. 값은 모두 HTML 이스케이프합니다. */

export interface OgMeta {
  title: string;
  description: string;
  url: string;
  /** 비공개 성격의 링크(/l, /i)는 검색 노출을 막습니다. */
  noindex?: boolean;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function renderOg(html: string, m: OgMeta): string {
  const title = escapeHtml(clip(m.title, 80));
  const desc = escapeHtml(clip(m.description, 160));
  const tags = [
    `<title>${title}</title>`,
    `<meta property="og:site_name" content="Ourkit" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${desc}" />`,
    `<meta property="og:url" content="${escapeHtml(m.url)}" />`,
    `<meta name="twitter:card" content="summary" />`,
    `<meta name="description" content="${desc}" />`,
    m.noindex ? `<meta name="robots" content="noindex" />` : "",
  ]
    .filter(Boolean)
    .join("\n    ");
  return html
    .replace(/<meta name="description"[^>]*>\s*/i, "")
    .replace(/<title>[^<]*<\/title>/i, tags);
}
