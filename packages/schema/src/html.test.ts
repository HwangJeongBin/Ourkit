import { describe, expect, it } from "vitest";
import { extractSecrets, normalizeAnswer, secretOpenAt, usesLocalStorage, utf8Bytes } from "./html";

const page = (block: string) =>
  `<!doctype html><html><head><title>퀴즈</title></head><body><h1>안녕</h1>${block}<script>go()</script></body></html>`;

describe("비밀 블록 떼어 내기", () => {
  it("블록을 떼어 내고 정답을 배열로 맞춤", () => {
    const r = extractSecrets(
      page(`<script type="application/ourkit-secrets">
        { "answers": { "q1": ["제주도", "제주"], "q2": "부산" },
          "locked": { "letter": { "content": "사랑해", "openAt": "2027-05-01", "or": "q1" } } }
      </script>`),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.secrets).toEqual({
      answers: { q1: ["제주도", "제주"], q2: ["부산"] },
      locked: { letter: { content: "사랑해", openAt: "2027-05-01", or: "q1" } },
    });
    expect(r.html).not.toContain("제주");
    expect(r.html).not.toContain("사랑해");
    expect(r.html).not.toContain("ourkit-secrets");
    expect(r.html).toContain("<script>go()</script>");
  });

  it("따옴표·대소문자·속성 순서가 달라도 떼어 냄", () => {
    for (const open of [
      "<script type='application/ourkit-secrets'>",
      "<SCRIPT id=s TYPE=application/ourkit-secrets >",
    ]) {
      const r = extractSecrets(page(`${open}{"answers":{"a":"비밀"}}</script >`));
      expect(r.ok, open).toBe(true);
      if (r.ok) expect(r.html).not.toContain("비밀");
    }
  });

  it("블록이 없으면 secrets=null, HTML 은 그대로", () => {
    const html = page("");
    expect(extractSecrets(html)).toEqual({ ok: true, html, secrets: null });
  });

  it("블록이 둘이거나, JSON 이 아니거나, 모양이 어긋나면 거절(정답이 새지 않게)", () => {
    const b = `<script type="application/ourkit-secrets">{"answers":{"a":"x"}}</script>`;
    expect(extractSecrets(page(b + b)).ok).toBe(false);
    expect(
      extractSecrets(page(`<script type="application/ourkit-secrets">{answers:}</script>`)).ok,
    ).toBe(false);
    // 닫는 태그가 없는 블록
    expect(
      extractSecrets(`<script type="application/ourkit-secrets">{"answers":{"a":"x"}}`).ok,
    ).toBe(false);
    // 형식에 맞지 않는 키·필드
    expect(
      extractSecrets(
        page(`<script type="application/ourkit-secrets">{"answers":{"a b":"x"}}</script>`),
      ).ok,
    ).toBe(false);
    expect(
      extractSecrets(page(`<script type="application/ourkit-secrets">{"hint":"x"}</script>`)).ok,
    ).toBe(false);
  });
});

describe("비밀 블록: AI가 자주 내는 모양", () => {
  const block = (json: string) =>
    extractSecrets(page(`<script type="application/ourkit-secrets">${json}</script>`));
  it("정답 칸이 비어 있어도 거절하지 않고 '정답 없음'으로 둡니다(검증 앱 3)", () => {
    const r = block('{"answers":{"q1":[],"q2":"","q3":["  ","제주"]}}');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.secrets?.answers).toEqual({ q1: [], q2: [], q3: ["제주"] });
  });
  it("거절할 때는 쉬운 말과, AI에게 줄 정확한 위치를 따로", () => {
    const r = block(`{"answers":{"q1":["${"가".repeat(201)}"]}}`);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.message).toBe(
      '정답을 숨겨 두는 부분(비밀 블록)에 문제가 있어요. "q1" 정답: 너무 길거나 많아요',
    );
    expect(r.message).not.toMatch(/[A-Za-z]{4,}/); // 영어 오류 문장이 보이지 않음
    expect(r.detail).toContain("answers.q1.0");
    const keys = block('{"hint":"x"}');
    expect(!keys.ok && keys.message).toContain("규칙에 없는 항목(hint)");
    const bad = block('{"answers":{"a b":"x"}}');
    expect(!bad.ok && bad.message).toContain(
      '"a b" 정답: 이름에 띄어쓰기·한글 같은 쓸 수 없는 글자가 있어요',
    );
  });
});

describe("올리기 전 검사 도우미", () => {
  it("localStorage 사용 여부와 UTF-8 크기", () => {
    expect(usesLocalStorage("localStorage.setItem('a','b')")).toBe(true);
    expect(usesLocalStorage("ourkit.me.set('a', 1)")).toBe(false);
    expect(utf8Bytes("가a")).toBe(4);
    expect(utf8Bytes("é😀")).toBe(Buffer.byteLength("é😀"));
  });
});

describe("비밀 도우미", () => {
  it("정답 비교는 공백·대소문자·조합형 차이를 무시", () => {
    expect(normalizeAnswer(" Jeju  Island ")).toBe("jejuisland");
    expect(normalizeAnswer("제주 도")).toBe(normalizeAnswer("제주도".normalize("NFD")));
  });
  it("openAt 에 시간대가 없으면 한국 시간", () => {
    expect(secretOpenAt("2027-05-01")?.toISOString()).toBe("2027-04-30T15:00:00.000Z");
    expect(secretOpenAt("2027-05-01 09:30")?.toISOString()).toBe("2027-05-01T00:30:00.000Z");
    expect(secretOpenAt("2027-05-01T09:30:00Z")?.toISOString()).toBe("2027-05-01T09:30:00.000Z");
    expect(secretOpenAt("언젠가")).toBeNull();
  });
});
