import { TEMPLATES } from "@ourkit/schema";
import { EMOJI_CHOICES, type ThemeId } from "@ourkit/tokens";

/** OG(링크 미리보기) 메타 태그를 index.html 에 넣습니다. 값은 모두 HTML 이스케이프합니다. */

export interface OgMeta {
  title: string;
  description: string;
  url: string;
  /** og:image 절대 주소 */
  image?: string;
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

/** 홈과 미리보기를 못 가져왔을 때 쓰는 기본 문구 */
export const DEFAULT_META = {
  title: "Ourkit",
  description: "친구·커플이 템플릿으로 만드는 작은 앱",
} as const;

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
    ...(m.image
      ? [
          `<meta property="og:image" content="${escapeHtml(m.image)}" />`,
          `<meta property="og:image:width" content="${OG_IMAGE_SIZE.width}" />`,
          `<meta property="og:image:height" content="${OG_IMAGE_SIZE.height}" />`,
          `<meta name="twitter:card" content="summary_large_image" />`,
        ]
      : [`<meta name="twitter:card" content="summary" />`]),
    `<meta name="description" content="${desc}" />`,
    m.noindex ? `<meta name="robots" content="noindex" />` : "",
  ]
    .filter(Boolean)
    .join("\n    ");
  // 빌드 때 홈용 태그가 이미 들어 있을 수 있어(homeOgHtml) 먼저 지우고 새로 넣습니다.
  return html
    .replace(/<meta (?:property="og:|name="twitter:|name="robots")[^>]*>\s*/gi, "")
    .replace(/<meta name="description"[^>]*>\s*/i, "")
    .replace(/<title>[^<]*<\/title>/i, tags);
}

/**
 * 홈("/")과 그 밖의 SPA 경로용 OG. 이 경로들은 Worker 를 거치지 않는 정적 파일이라
 * 배포 빌드 때 dist/index.html 에 미리 넣습니다(scripts/home-og.ts).
 */
export function homeOgHtml(html: string, site: string): string {
  const origin = site.replace(/\/$/, "");
  return renderOg(html, {
    ...DEFAULT_META,
    url: `${origin}/`,
    image: ogImageUrl(origin, "cream", OG_FALLBACK_EMOJI),
  });
}

// ── OG 이미지 ─────────────────────────────────────────────
// 요청마다 그리면 Workers 무료 플랜의 CPU 한도(요청당 10ms)를 넘으므로,
// 테마 × 대표 이모지 조합을 미리 그려 정적 파일(public/og)로 둡니다(scripts/og-images.ts).
// 제목·설명은 이미지가 아니라 카드 글자(og:title·og:description)로 보입니다.

export const OG_IMAGE_SIZE = { width: 1200, height: 630 } as const;
/** 이미지 디자인을 바꾸면 올립니다. 카카오톡 등은 이미지 주소로 캐시합니다. */
export const OG_IMAGE_VERSION = 1;
/** 목록에 없는 이모지(직접 입력)일 때 쓰는 이모지 */
export const OG_FALLBACK_EMOJI = "✨";

/** 미리 그려 두는 이모지: 추천 목록 + 템플릿 대표 이모지 */
export const OG_EMOJIS: readonly string[] = [
  ...new Set<string>([...EMOJI_CHOICES, ...TEMPLATES.map((t) => t.emoji)]),
];

/** 파일 이름용: 코드 포인트(16진수)를 - 로 잇고, 모양 선택자(FE0F)는 뺍니다. */
export function emojiSlug(emoji: string): string {
  return [...emoji]
    .map((c) => (c.codePointAt(0) ?? 0).toString(16))
    .filter((h) => h !== "fe0f")
    .join("-");
}

export function ogImageFile(theme: ThemeId, emoji: string): string {
  const known = OG_EMOJIS.includes(emoji) ? emoji : OG_FALLBACK_EMOJI;
  return `og/${theme}-${emojiSlug(known)}.png`;
}

/** og:image 절대 주소 */
export function ogImageUrl(site: string, theme: ThemeId, emoji: string): string {
  return `${site}/${ogImageFile(theme, emoji)}?v=${OG_IMAGE_VERSION}`;
}
