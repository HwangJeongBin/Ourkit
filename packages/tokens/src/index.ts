/**
 * Ourkit 디자인 토큰.
 * 웹(Tailwind)과 나중의 앱(NativeWind)이 같은 값을 읽습니다. 의존성이 없는 순수 TS 로 둡니다.
 * 색은 "R G B" 문자열로 두어 CSS 변수(rgb(var(--x) / <alpha>))로 바로 쓸 수 있게 합니다.
 */

export type Rgb = `${number} ${number} ${number}`;

export interface ThemePreset {
  id: string;
  /** 사용자에게 보이는 이름 */
  name: string;
  dark: boolean;
  /** 배경 */
  bg: Rgb;
  /** 카드·입력창 */
  surface: Rgb;
  /** 본문 글자 */
  text: Rgb;
  /** 보조 글자 */
  muted: Rgb;
  /** 테두리 */
  line: Rgb;
}

/** 앱(미니앱) 테마 프리셋. 사용자는 이 중 하나와 강조색, 대표 이모지를 고릅니다. */
export const THEMES = [
  {
    id: "cream",
    name: "크림",
    dark: false,
    bg: "255 249 242",
    surface: "255 255 255",
    text: "41 37 36",
    muted: "120 113 108",
    line: "238 228 216",
  },
  {
    id: "blossom",
    name: "벚꽃",
    dark: false,
    bg: "255 241 245",
    surface: "255 255 255",
    text: "68 32 46",
    muted: "150 110 124",
    line: "250 218 228",
  },
  {
    id: "mint",
    name: "민트",
    dark: false,
    bg: "236 252 245",
    surface: "255 255 255",
    text: "22 52 43",
    muted: "94 128 116",
    line: "205 238 224",
  },
  {
    id: "sky",
    name: "하늘",
    dark: false,
    bg: "238 246 255",
    surface: "255 255 255",
    text: "23 37 64",
    muted: "100 116 145",
    line: "213 228 248",
  },
  {
    id: "lemon",
    name: "레몬",
    dark: false,
    bg: "255 252 228",
    surface: "255 255 255",
    text: "56 48 20",
    muted: "128 118 82",
    line: "243 234 186",
  },
  {
    id: "lavender",
    name: "라벤더",
    dark: false,
    bg: "245 242 255",
    surface: "255 255 255",
    text: "44 34 74",
    muted: "116 106 150",
    line: "226 220 250",
  },
  {
    id: "peach",
    name: "복숭아",
    dark: false,
    bg: "255 239 228",
    surface: "255 255 255",
    text: "66 38 24",
    muted: "146 108 88",
    line: "250 220 200",
  },
  {
    id: "night",
    name: "밤하늘",
    dark: true,
    bg: "26 27 40",
    surface: "38 40 58",
    text: "241 241 247",
    muted: "164 166 190",
    line: "58 61 86",
  },
] as const satisfies readonly ThemePreset[];

export type ThemeId = (typeof THEMES)[number]["id"];
export const THEME_IDS = THEMES.map((t) => t.id) as [ThemeId, ...ThemeId[]];

/** 강조색. 버튼·진행 막대 등에 쓰고, 위에 올라가는 글자는 흰색입니다(대비 3:1 이상). */
export const ACCENTS = [
  { id: "coral", name: "코랄", rgb: "232 76 76" },
  { id: "rose", name: "로즈", rgb: "219 39 119" },
  { id: "orange", name: "오렌지", rgb: "234 88 12" },
  { id: "green", name: "초록", rgb: "22 140 70" },
  { id: "teal", name: "청록", rgb: "13 128 118" },
  { id: "blue", name: "파랑", rgb: "37 99 235" },
  { id: "indigo", name: "남색", rgb: "79 70 229" },
  { id: "violet", name: "보라", rgb: "124 58 237" },
] as const satisfies readonly { id: string; name: string; rgb: Rgb }[];

export type AccentId = (typeof ACCENTS)[number]["id"];
export const ACCENT_IDS = ACCENTS.map((a) => a.id) as [AccentId, ...AccentId[]];

/** 대표 이모지 추천 목록(직접 입력도 가능). */
export const EMOJI_CHOICES = [
  "💞",
  "🙋",
  "💌",
  "✨",
  "🎉",
  "🍀",
  "🌙",
  "🐰",
  "🐻",
  "☕",
  "📸",
  "🎈",
] as const;

/** 플랫폼 화면(공간·편집 등)의 기본 테마 */
export const BASE_THEME: { theme: ThemeId; accent: AccentId } = { theme: "cream", accent: "coral" };

export const radius = { sm: 8, md: 12, lg: 16, xl: 24 } as const;

export const fonts = {
  sans: ["Pretendard Variable", "Pretendard", "system-ui", "-apple-system", "sans-serif"],
  display: ["Jua", "Pretendard Variable", "system-ui", "sans-serif"],
} as const;

export function themeById(id: string): ThemePreset {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

export function accentById(id: string) {
  return ACCENTS.find((a) => a.id === id) ?? ACCENTS[0];
}

/** 테마를 CSS 변수로. 웹은 style 에, NativeWind 는 vars() 에 넣어 씁니다. */
export function themeVars(theme: string, accent: string): Record<string, string> {
  const t = themeById(theme);
  return {
    "--ok-bg": t.bg,
    "--ok-surface": t.surface,
    "--ok-text": t.text,
    "--ok-muted": t.muted,
    "--ok-line": t.line,
    "--ok-accent": accentById(accent).rgb,
  };
}
