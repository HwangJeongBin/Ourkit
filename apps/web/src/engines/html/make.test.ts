import { HTML_MAX_BYTES } from "@ourkit/schema";
import { describe, expect, it } from "vitest";
import { RUN_CDN } from "../../../server/run";
import {
  blockedHosts,
  buildCheckFixPrompt,
  buildEditPrompt,
  buildPrompt,
  checkHtml,
  checkProblems,
  cleanPasted,
  fixRequest,
  guessTitle,
} from "./make";

const SECRETS =
  '<script type="application/ourkit-secrets">{"answers":{"q1":["사과"]},"locked":{"letter":{"content":"안녕","openAt":"2027-05-01"}}}</script>';
const APP = `<!doctype html><html><head><title>저녁 투표</title></head><body><button>투표</button><script>ourkit.ready()</script>${SECRETS}</body></html>`;

describe("buildPrompt", () => {
  it("설명과 허용 CDN·비밀 블록 규칙을 넣습니다", () => {
    const p = buildPrompt("  우리 가족 저녁 메뉴 투표  ");
    expect(p).toContain("[만들 앱] 우리 가족 저녁 메뉴 투표\n");
    for (const u of RUN_CDN) expect(p).toContain(u.replace("https://", ""));
    expect(p).toContain("application/ourkit-secrets");
    expect(p).toContain("ourkit.members()");
    // 반응속도처럼 작을수록 좋은 점수(검증 앱 2): 빠지면 가장 느린 사람이 1등
    expect(p).toContain("{ lowerIsBetter: true }");
    expect(p).toContain("ourkit.room.send(데이터)");
    expect(p).toContain("room 이 아니라 collection");
  });
  it("새 앱 부탁 글에는 예시 내용과 앱 안 편집(⚙️) 안내가 붙고, 고치기 글에는 붙지 않습니다", () => {
    const p = buildPrompt("밸런스 게임");
    expect(p).toContain("[잘 만드는 법]");
    expect(p).toContain("me.canEdit");
    expect(p).toContain('ourkit.shared.set("settings", 값)');
    expect(p).toContain("{ me: { name, canEdit } }");
    // 규칙 다음에 잘 만드는 법
    expect(p.indexOf("[규칙]")).toBeLessThan(p.indexOf("[잘 만드는 법]"));
    expect(buildEditPrompt("버튼 크게", "<p>a</p>")).not.toContain("[잘 만드는 법]");
    const fix = buildCheckFixPrompt(checkHtml("<script>localStorage.x=1</script>"), "<p>a</p>");
    expect(fix?.text).not.toContain("[잘 만드는 법]");
  });
  it("설명이 없으면 이어서 설명한다고 적고, 긴 설명은 자릅니다", () => {
    expect(buildPrompt(" ")).toContain("내가 이어서 설명할게");
    expect(buildPrompt("가".repeat(500))).toContain(`${"가".repeat(300)}\n`);
    expect(buildPrompt("가".repeat(500))).not.toContain("가".repeat(301));
  });
  it("고치기 프롬프트에는 지금 코드가 그대로 붙습니다(설명 길이 제한에 잘리지 않음)", () => {
    const html = `<p>${"x".repeat(1000)}</p>`;
    const p = buildEditPrompt("버튼 크게", html);
    expect(p).toContain("고칠 점: 버튼 크게");
    expect(p).toContain(`[지금 코드]\n\`\`\`html\n${html}\n\`\`\``);
  });
});

describe("cleanPasted", () => {
  it("코드 블록 표시를 뗍니다", () => {
    expect(cleanPasted("```html\n<p>a</p>\n```")).toBe("<p>a</p>");
    expect(cleanPasted("  ```\n<p>a</p>```  ")).toBe("<p>a</p>");
  });
  it("코드 블록이 아니면 앞뒤 공백만 뗍니다", () => {
    expect(cleanPasted("  <p>```</p>\n")).toBe("<p>```</p>");
  });
});

describe("guessTitle", () => {
  it("<title> 을 풀어 40자까지", () => {
    expect(guessTitle("<title>\n  A &amp; B  </title>")).toBe("A & B");
    expect(guessTitle(`<title>${"가".repeat(50)}</title>`)).toBe("가".repeat(40));
    expect(guessTitle("<p>없음</p>")).toBe("");
  });
});

describe("checkHtml", () => {
  it("빈 값·HTML 아님·너무 큼은 올릴 수 없습니다", () => {
    expect(checkHtml("").ok).toBe(false);
    const notHtml = checkHtml("그냥 글이에요");
    expect(notHtml.ok).toBe(false);
    expect(notHtml.items.at(-1)?.text).toContain("앱 코드가 아닌 것 같아요");
    const big = checkHtml(`<p>${"a".repeat(HTML_MAX_BYTES)}</p>`);
    expect(big.ok).toBe(false);
    expect(big.items.at(-1)?.text).toContain("1MB 이하");
  });
  it("비밀 블록을 떼고 따로 보관했다고 알립니다", () => {
    const c = checkHtml(APP);
    expect(c.ok).toBe(true);
    expect(c.html).not.toContain("ourkit-secrets");
    expect(c.html).not.toContain("사과");
    expect(c.secrets?.answers.q1).toEqual(["사과"]);
    expect(c.items.map((i) => i.text)).toContain(
      "비밀 정답 1개와 잠긴 내용 1개를 따로 보관했어요. 앱 화면에는 보이지 않아요.",
    );
  });
  it("비밀 블록이 깨지면 올릴 수 없습니다", () => {
    const c = checkHtml('<p>x</p><script type="application/ourkit-secrets">{깨짐</script>');
    expect(c.ok).toBe(false);
    expect(c.html).toBeNull();
    // 올릴 수 없어도 AI에게 고쳐 달라는 글은 만들 수 있음(정확한 위치 포함)
    const src =
      '<p>x</p><script type="application/ourkit-secrets">{"answers":{"q 1":"a"}}</script>';
    const p = buildCheckFixPrompt(checkHtml(src), src)?.text;
    expect(p).toContain("application/ourkit-secrets 블록의 answers.q 1");
    expect(p).toContain(src);
  });
  it("정답이 빈 문제는 올릴 수 있되, 늘 틀린다고 알리고 고칠 점을 줍니다(검증 앱 3)", () => {
    const c = checkHtml(
      '<p>x</p><script>ourkit.ready()</script><script type="application/ourkit-secrets">{"answers":{"q1":[],"q2":"제주"}}</script>',
    );
    expect(c.ok).toBe(true);
    const warn = c.items.find((i) => i.level === "warn");
    expect(warn?.text).toBe(
      '정답이 비어 있는 문제가 있어요("q1"). 이 문제는 누가 답해도 틀렸다고 나와요.',
    );
    expect(warn?.fix).toContain("q1 정답이 비어 있어");
  });
  it("localStorage·외부 전송·허용 안 된 주소·저장 없음을 경고합니다", () => {
    const c = checkHtml(
      '<script src="https://evil.example/x.js"></script><link href="https://fonts.googleapis.com/css2" rel="stylesheet"><script>fetch("/x");localStorage.x=1</script>',
    );
    expect(c.ok).toBe(true);
    const texts = c.items.map((i) => `${i.level}:${i.text}`).join("\n");
    expect(texts).toContain("warn:나만 보는 앱이에요");
    expect(texts).toContain("warn:인터넷에서 정보를 가져오거나 보내는 부분은 동작하지 않아요.");
    expect(texts).toContain("evil.example");
    expect(texts).not.toContain("fonts.googleapis.com");
    expect(texts).not.toContain("기록이 남지 않는 앱");
    expect(checkHtml("<p>hi</p>").items.map((i) => i.level)).toEqual(["ok", "info"]);
  });
  it("window.ourkit 을 다른 이름으로 받아 써도 저장 기능이 있다고 봅니다", () => {
    const noSave = (code: string) =>
      checkHtml(`<p>x</p><script>${code}</script>`).items.some((i) =>
        i.text.includes("기록이 남지 않는 앱"),
      );
    // AI가 실제로 자주 쓰는 모양(검증 앱 1에서 경고가 잘못 뜬 경우)
    expect(
      noSave("const api = window.ourkit || makeMemoryStore(); api.collection('v').add({})"),
    ).toBe(false);
    expect(noSave("const ok = window.ourkit ?? fake; await ok.ready()")).toBe(false);
    expect(noSave("await window.ourkit?.ready()")).toBe(false);
    expect(noSave("await ourkit?.ready()")).toBe(false);
    expect(noSave('const s = window["ourkit"]; s.me.get("a")')).toBe(false);
    expect(noSave("const { collection } = ourkit")).toBe(false);
    expect(noSave("await ourkit.ready()")).toBe(false);
    // 화면 글자의 "Ourkit"·이름에 ourkit 이 들어간 변수는 저장으로 치지 않음
    expect(noSave("document.title = 'Ourkit에 올리면 저장돼요'; let myourkit = 1")).toBe(true);
    expect(noSave("let count = 0")).toBe(true);
  });
});

describe("buildCheckFixPrompt", () => {
  it("고칠 점이 있으면 규칙·고칠 점·지금 코드를 한 번에 담습니다", () => {
    const html =
      '<script src="https://evil.example/x.js"></script><script>localStorage.x=1</script>';
    const p = buildCheckFixPrompt(checkHtml(html), html)?.text;
    expect(p).toContain("window.ourkit"); // 규칙(프롬프트 없이 만든 코드여도 새 대화에서 고칠 수 있게)
    expect(p).toContain("- localStorage 대신 window.ourkit 으로 저장");
    expect(p).toContain("- evil.example 에서 불러오는 부분을 빼거나");
    expect(p).toContain(`[지금 코드]\n\`\`\`html\n${html}\n\`\`\``);
  });
  it("저장 없음도 고칠 점으로 넣고, 고칠 것이 없으면 null", () => {
    expect(buildCheckFixPrompt(checkHtml("<p>hi</p>"), "<p>hi</p>")?.text).toContain(
      "앱을 나갔다 다시 들어와도 내용이 남도록",
    );
    expect(buildCheckFixPrompt(checkHtml(APP), APP)).toBeNull();
  });
  it("코드가 아니거나 끊겼으면, 고칠 글 대신 같은 대화창에 보낼 말(전체 코드 다시 받기)", () => {
    const text = "네! 아래처럼 만들면 돼요. 먼저 index.html 파일을 만들고…";
    const notCode = checkHtml(text);
    expect(notCode.ok).toBe(false);
    expect(notCode.items.at(-1)?.text).toContain("앱 코드가 아닌 것 같아요");
    expect(buildCheckFixPrompt(notCode, text)).toEqual({
      kind: "ask",
      text: expect.stringContaining("HTML 파일 하나로 된 전체 코드"),
    });
    // 휴대폰에서 일부만 복사: 여는 script 만 있고 닫는 태그가 없음
    const cut = "<!doctype html><html><body><button>투표</button><script>ourkit.ready();\nfunc";
    const c = checkHtml(cut);
    expect(c.ok).toBe(true);
    expect(c.items.some((i) => i.text.startsWith("코드가 중간에 끊긴 것 같아요"))).toBe(true);
    expect(buildCheckFixPrompt(c, cut)?.kind).toBe("ask");
    // 온전한 코드에는 끊김 경고 없음
    expect(checkHtml(APP).items.some((i) => i.text.includes("끊긴"))).toBe(false);
  });
});

describe("blockedHosts", () => {
  it("허용한 CDN 과 구글 글꼴은 빼고, 중복 없이", () => {
    const cdn = new URL(RUN_CDN[0] as string).host;
    expect(
      blockedHosts(
        `<script src="https://${cdn}/a.js"></script><script src="//A.example/x"></script><link href='https://a.example/y'><img src="https://img.example/z">`,
      ),
    ).toEqual(["a.example"]);
  });
});

describe("fixRequest", () => {
  it("같은 오류는 한 번만, 최대 5줄", () => {
    const errs = Array.from({ length: 8 }, (_, i) => ({
      kind: "error" as const,
      message: `오류 ${i % 6}`,
      where: i === 0 ? "line 3" : "",
    }));
    errs.push({ kind: "error", message: "오류 0", where: "line 3" });
    const t = fixRequest(errs);
    expect(t).toContain("- [line 3] 오류 0");
    expect(t.match(/^- /gm)).toHaveLength(5);
    expect(fixRequest([])).toContain("- (오류 내용 없음)");
  });
});

describe("checkProblems", () => {
  it("고치는 게 좋은 것(warn·error)만, 알려 주기만 하는 것(info)은 빼고", () => {
    expect(checkProblems(null)).toEqual([]);
    expect(checkProblems(checkHtml(APP))).toEqual([]);
    // 기록이 남지 않는 앱(info)은 문제로 보지 않음
    expect(checkProblems(checkHtml("<p>안녕</p>"))).toEqual([]);
    const warn = checkProblems(checkHtml("<p>안녕</p><script>localStorage.x=1</script>"));
    expect(warn).toHaveLength(1);
    expect(warn[0]).toContain("나만 보는 앱");
    const error = checkProblems(checkHtml("설명 글만 복사했어요"));
    expect(error[0]).toContain("앱 코드가 아닌 것 같아요");
  });
});
