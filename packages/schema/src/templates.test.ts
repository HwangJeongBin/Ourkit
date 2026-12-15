import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { APP_SEED_MAX } from "./apps";
import {
  AppTheme,
  ENGINES,
  ENGINE_CONFIG,
  QuizConfig,
  QuizPrivateConfig,
  RECORD_INPUT,
  gradeQuiz,
} from "./engines";
import { HTML_MAX_BYTES, extractSecrets, usesLocalStorage, utf8Bytes } from "./html";
import { HTML_TEMPLATES } from "./html-templates.gen";
import {
  HTML_MEMBER_ONLY_TEMPLATES,
  STORE_FILTERS,
  StoreFilter,
  TEMPLATES,
  type TemplateCategory,
  htmlLinkShareable,
  isUserMadeHtml,
  matchesStoreFilter,
  similarTemplates,
  sortTemplates,
  templateLinkShareable,
  templatesForSpace,
  toTemplateSummary,
} from "./templates";

const htmlTemplates = TEMPLATES.filter((t) => t.engine === "html");

describe("템플릿", () => {
  it("모든 템플릿 설정이 자기 엔진의 설정 스키마를 통과", () => {
    // HTML 템플릿 설정(versionId·source)은 서버가 만들 때 채우므로 테마만 봅니다.
    for (const t of htmlTemplates) {
      expect(Object.keys(t.config), t.id).toEqual(["theme"]);
      expect(AppTheme.safeParse(t.config.theme).success, t.id).toBe(true);
      expect(t.privateConfig, t.id).toBeUndefined();
    }
    for (const t of TEMPLATES.filter((x) => x.engine !== "html")) {
      const r = ENGINE_CONFIG[t.engine].config.safeParse(t.config);
      expect(r.success, `${t.id}: ${JSON.stringify(r.error?.issues)}`).toBe(true);
      const spec = ENGINE_CONFIG[t.engine].privateConfig;
      if (spec) expect(spec.safeParse(t.privateConfig).success, t.id).toBe(true);
      else expect(t.privateConfig, t.id).toBeUndefined();
    }
  });

  it("처음 기록은 엔진에 있는 컬렉션이고 기록 입력 형식에 맞음", () => {
    for (const t of TEMPLATES) {
      const seed = t.seed ?? {};
      const total = Object.values(seed).reduce((n, list) => n + list.length, 0);
      expect(total).toBeLessThanOrEqual(APP_SEED_MAX);
      for (const [name, list] of Object.entries(seed)) {
        expect(ENGINES[t.engine].collections[name], `${t.id}/${name}`).toBeDefined();
        for (const rec of list) {
          expect(RECORD_INPUT[`${t.engine}/${name}`]?.add.safeParse(rec).success).toBe(true);
        }
      }
    }
  });

  it("퀴즈 템플릿의 정답 수가 문제 수와 같고 선택지 안에 있음", () => {
    for (const t of TEMPLATES.filter((x) => x.engine === "quiz")) {
      const qs = QuizConfig.parse(t.config).questions;
      const { answers } = QuizPrivateConfig.parse(t.privateConfig);
      expect(answers).toHaveLength(qs.length);
      answers.forEach((a, i) => expect(a).toBeLessThan(qs[i]?.choices.length ?? 0));
    }
  });

  it("엔진 템플릿 5개(엔진 4개 모두 사용) + HTML 28개, id 가 겹치지 않음", () => {
    const engineTemplates = TEMPLATES.filter((t) => t.engine !== "html");
    expect(engineTemplates).toHaveLength(5);
    expect(new Set(engineTemplates.map((t) => t.engine))).toEqual(
      new Set(["qna", "checklist", "quiz", "message"]),
    );
    expect(htmlTemplates).toHaveLength(28);
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
    // 코드는 목록 상수에 넣지 않음(웹 번들 크기)
    for (const t of TEMPLATES) expect(t.html, t.id).toBeUndefined();
  });
});

describe("HTML 템플릿 코드", () => {
  it("html-templates.gen.ts 가 templates/ 원본과 같음(pnpm gen:templates)", () => {
    const script = fileURLToPath(
      new URL("../../../scripts/gen-html-templates.mjs", import.meta.url),
    );
    expect(() =>
      execFileSync(process.execPath, [script, "--check"], { stdio: "pipe" }),
    ).not.toThrow();
  });

  it("목록과 코드 파일이 하나씩 짝지어짐", () => {
    expect(Object.keys(HTML_TEMPLATES).sort()).toEqual(htmlTemplates.map((t) => t.id).sort());
  });

  it.each(htmlTemplates.map((t) => [t.id]))(
    "%s: 올리기 규칙을 통과하고 window.ourkit 으로만 저장",
    (id) => {
      const html = HTML_TEMPLATES[id] ?? "";
      expect(utf8Bytes(html)).toBeLessThan(HTML_MAX_BYTES / 10);
      const r = extractSecrets(html);
      expect(r.ok && r.secrets).toBe(null); // 비밀 블록 없음(정답은 만든 사람이 앱 안에서 정함)
      expect(usesLocalStorage(html)).toBe(false);
      expect(html).not.toMatch(/bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/);
      expect(html).not.toMatch(/<!--@(style|script)-->/);
      expect(html).toContain("window.ourkit");
      expect(html).toMatch(/<meta name="viewport"/);
      expect(html).toMatch(/<html lang="ko">/);
      // 외부에서 불러오는 것은 Pretendard 글꼴(jsDelivr)뿐
      const external = [...html.matchAll(/(?:src|href)="(https?:[^"]+)"/g)].map((m) => m[1]);
      for (const u of external)
        expect(u).toMatch(/^https:\/\/cdn\.jsdelivr\.net\/gh\/orioncactus\/pretendard@v1\.3\.9\//);
    },
  );
});

describe("HTML 앱 링크 공유", () => {
  it("멤버끼리만 쓰는 템플릿만 빼고, 직접 만든 앱도 됨(4-4)", () => {
    for (const id of HTML_MEMBER_ONLY_TEMPLATES) expect(HTML_TEMPLATES[id], id).toBeDefined();
    expect(htmlLinkShareable("template:family-trip")).toBe(true);
    expect(htmlLinkShareable("template:manitto")).toBe(false);
    expect(htmlLinkShareable("template:anniversary")).toBe(false);
    expect(htmlLinkShareable("template:heart-together")).toBe(false);
    expect(htmlLinkShareable("user")).toBe(true);
    expect(htmlLinkShareable(undefined)).toBe(false);
  });

  it("사용자가 만든 앱 표시: 직접 만들거나 코드를 고친 HTML 앱만", () => {
    expect(isUserMadeHtml("html", { source: "user" })).toBe(true);
    expect(isUserMadeHtml("html", {})).toBe(true);
    expect(isUserMadeHtml("html", { source: "template:balance-game" })).toBe(false);
    expect(isUserMadeHtml("checklist", {})).toBe(false);
  });
});

describe("공간 종류별 템플릿", () => {
  it("함께 쓰는 공간: 그 종류 템플릿이 먼저, 나머지는 아래로 빠짐없이", () => {
    for (const kind of ["couple", "friends", "family"] as const) {
      const { fit, others } = templatesForSpace(TEMPLATES, kind);
      expect(fit.length, kind).toBeGreaterThan(0);
      expect(fit.every((t) => t.category === kind || t.category === "all")).toBe(true);
      // 그 종류 것이 먼저, 공통은 그 뒤
      const firstAll = fit.findIndex((t) => t.category === "all");
      expect(firstAll).toBeGreaterThan(0);
      expect(fit.slice(firstAll).every((t) => t.category === "all")).toBe(true);
      expect(fit.map((t) => t.id)).toContain("dinner-menu");
      expect(others.every((t) => t.category !== kind && t.category !== "all")).toBe(true);
      expect(fit.length + others.length).toBe(TEMPLATES.length);
    }
  });

  it("공개 공간: 링크로 공유할 수 있는 템플릿만, 멤버 전용은 숨김", () => {
    const { fit, others } = templatesForSpace(TEMPLATES, "public");
    expect(others).toEqual([]);
    const ids = fit.map((t) => t.id);
    for (const id of HTML_MEMBER_ONLY_TEMPLATES) expect(ids).not.toContain(id);
    expect(ids).toContain("about-me");
    expect(ids).toContain("balance-game");
    expect(ids).toContain("dinner-menu");
    // 링크 공유 판정(htmlLinkShareable)과 같은 결과
    for (const t of htmlTemplates) {
      expect(templateLinkShareable(t), t.id).toBe(htmlLinkShareable(`template:${t.id}`));
    }
  });
});

describe("퀴즈 채점", () => {
  it("맞힌 수와 문항별 정답 여부", () => {
    expect(gradeQuiz([1, 0, 2], [1, 1, 2])).toEqual({
      choices: [1, 1, 2],
      correct: [true, false, true],
      score: 2,
      total: 3,
    });
  });
});

describe("스토어 게임 칩", () => {
  it("게임 표시가 붙은 템플릿만 게임 칩에, 뽑기 도구는 빠짐", () => {
    const games = TEMPLATES.filter((t) => matchesStoreFilter(toTemplateSummary(t), "game")).map(
      (t) => t.id,
    );
    expect(games.sort()).toEqual(
      [
        "balance-game",
        "bomb-pass",
        "one-to-25",
        "reaction",
        "role-cards",
        "tap-rush",
        "telepathy",
        "ten-seconds",
        "up-down",
      ].sort(),
    );
    for (const id of ["ladder", "roulette", "lots", "team-maker", "finger-pick"]) {
      expect(games, id).not.toContain(id);
    }
  });

  it("분류 칩은 game 표시와 상관없이 분류대로", () => {
    const found = TEMPLATES.find((x) => x.id === "balance-game");
    if (!found) throw new Error("balance-game 없음");
    const t = toTemplateSummary(found);
    expect(t.game).toBe(true);
    expect(matchesStoreFilter(t, "friends")).toBe(true);
    expect(matchesStoreFilter(t, "couple")).toBe(false);
    expect(StoreFilter.safeParse("game").success).toBe(true);
    expect(StoreFilter.safeParse("games").success).toBe(false);
    expect(STORE_FILTERS[0]).toBe("game");
  });
});

describe("스토어 정렬", () => {
  const t = (name: string, addedAt: string, uses: number) => ({ name, addedAt, uses });
  const list = [t("나", "2026-12-04", 3), t("가", "2026-12-07", 0), t("다", "2026-12-07", 9)];
  const names = (xs: { name: string }[]) => xs.map((x) => x.name).join("");

  it("인기순은 많이 쓰는 순, 최신순은 같은 날이면 인기순, 이름순은 가나다", () => {
    expect(names(sortTemplates(list, "popular"))).toBe("다나가");
    expect(names(sortTemplates(list, "new"))).toBe("다가나");
    expect(names(sortTemplates(list, "name"))).toBe("가나다");
    expect(names(list)).toBe("나가다"); // 원본은 그대로
  });

  it("모든 템플릿 요약에 들어온 날이 있음", () => {
    for (const x of TEMPLATES) expect(toTemplateSummary(x).addedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("비슷한 앱", () => {
  const t = (id: string, category: TemplateCategory, uses: number) => ({ id, category, uses });
  const list = [
    t("a", "couple", 1),
    t("b", "couple", 9),
    t("c", "friends", 50),
    t("d", "all", 2),
    t("e", "couple", 3),
    t("f", "family", 7),
  ];
  it("같은 분류 인기순 → 기타 → 나머지 인기순, 자기는 빼고", () => {
    expect(similarTemplates(list, list[0]).map((x) => x.id)).toEqual(["b", "e", "d", "c"]);
    expect(similarTemplates(list, list[3], 3).map((x) => x.id)).toEqual(["c", "b", "f"]);
  });
});
