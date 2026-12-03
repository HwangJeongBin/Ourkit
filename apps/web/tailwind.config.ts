import { fonts, radius } from "@ourkit/tokens";
import type { Config } from "tailwindcss";

/** 색은 CSS 변수(테마)로, 글꼴·모서리는 @ourkit/tokens 에서 읽습니다. NativeWind 도 같은 토큰을 씁니다. */
const v = (name: string) => `rgb(var(--ok-${name}) / <alpha-value>)`;

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: v("bg"),
        surface: v("surface"),
        ink: v("text"),
        muted: v("muted"),
        line: v("line"),
        accent: v("accent"),
      },
      fontFamily: { sans: [...fonts.sans], display: [...fonts.display] },
      borderRadius: {
        sm: `${radius.sm}px`,
        md: `${radius.md}px`,
        lg: `${radius.lg}px`,
        xl: `${radius.xl}px`,
      },
    },
  },
  plugins: [],
} satisfies Config;
