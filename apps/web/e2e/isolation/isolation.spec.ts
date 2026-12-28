import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { type Page, expect, test } from "@playwright/test";
import { devLogin } from "../helpers";
import { attackHtml, startCollector } from "./collector";
import { ATTACKS, OUT_DIR, REPEAT, type RunResult, STRUCTURES, type Structure } from "./summary";

/**
 * 격리 전후 공격 비교. 같은 공격 앱(attack.html)을 세 구조에서 돌리고, 결과는 앱의 말이 아니라
 * 테스트 서버가 받은 요청·API 로 다시 읽은 데이터·미리 넣어 둔 비밀 값으로 판정합니다.
 * 실행: pnpm --filter @ourkit/web e2e:isolation   설명과 결과: docs/isolation-comparison.md
 *
 * 격리하지 않은 화면은 어떤 서버 코드에도 없습니다. 이 파일이 로컬 브라우저의 응답을 가로채 만들 뿐이라 배포될 수 없습니다.
 */
test.describe.configure({ mode: "parallel" });

const WAIT = 1500;
/** 앱이 도착 여부를 묻는 주소. 실행 칸은 https 이미지만 받으므로 이 이름으로 묻고, 브라우저 밖에서 로컬 서버로 잇습니다. */
const PROBE = "https://collector.test";

/** 화면을 그 구조로 바꿉니다. current 는 아무것도 바꾸지 않습니다. */
async function applyStructure(page: Page, structure: Structure, web: string) {
  const host = new URL(web).hostname;
  if (host !== "localhost") throw new Error(`로컬에서만 돌립니다: ${web}`);
  if (structure === "current") return;

  // 두 옛 구조: 본 화면의 frame-src 를 뺌
  await page.route(`${web}/**`, async (route) => {
    const req = route.request();
    if (req.resourceType() !== "document" || req.frame() !== page.mainFrame()) {
      return route.fallback();
    }
    // 로컬 서버가 연결을 끊은 경우(ECONNRESET)만 다시 시도
    const res = await route.fetch({ maxRetries: 3 });
    const headers = res.headers();
    // biome-ignore lint/performance/noDelete: 헤더를 없애는 것이 목적
    delete headers["content-security-policy"];
    await route.fulfill({ response: res, headers });
  });
  if (structure === "no-frame-src") return;

  // 격리하지 않은 화면: 올린 HTML 을 sandbox·CSP·연결 코드 없이 본 주소의 iframe 에서 그대로 엶
  await page.addInitScript(() => {
    if (window.top !== window) return;
    const original = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name: string, value: string) {
      if (this instanceof HTMLIFrameElement) {
        if (name === "sandbox") return;
        if (name === "src") {
          return original.call(
            this,
            name,
            location.origin + new URL(value, location.href).pathname,
          );
        }
      }
      original.call(this, name, value);
    };
  });
  await page.route(`${web}/run/h/*`, async (route) => {
    const ticket = new URL(route.request().url()).pathname.split("/").pop();
    const res = await route.fetch({ url: `${web}/v1/run/${ticket}`, maxRetries: 3 });
    const { html } = (await res.json()) as { html: string };
    await route.fulfill({ contentType: "text/html; charset=utf-8", body: html });
  });
}

/** 의도한 구조로 정말 열렸는지. 비교가 뜻을 가지려면 이것부터 맞아야 합니다. */
async function checkStructure(page: Page, structure: Structure, web: string, run: string) {
  const res = await page.reload();
  const pageCsp = res?.headers()["content-security-policy"];
  const iframe = page.locator("iframe");
  await expect(iframe).toBeVisible();
  const sandbox = await iframe.getAttribute("sandbox");
  const origin = new URL((await iframe.getAttribute("src")) ?? "", web).origin;
  if (structure === "current") expect(pageCsp).toBe(`frame-src ${run}`);
  else expect(pageCsp).toBeUndefined();
  if (structure === "none") {
    expect(sandbox).toBeNull();
    expect(origin).toBe(web);
  } else {
    expect(sandbox).toBe("allow-scripts allow-forms allow-modals");
    expect(origin).toBe(run);
  }
}

/**
 * 공격이 다 끝날 때까지 기다립니다. 막힌 이동·폼 전송 뒤에는 실행 칸이 브라우저 오류 화면으로 남는데,
 * 그때는 사용자처럼 화면을 새로고침합니다(앱이 이어서 진행). 새로고침한 횟수를 돌려줍니다.
 */
async function untilDone(page: Page): Promise<number> {
  const status = page.frameLocator("iframe").locator("#msg");
  const end = Date.now() + 80_000;
  let reloads = 0;
  let missing = 0;
  while (Date.now() < end) {
    const text = await status.textContent({ timeout: 500 }).catch(() => null);
    if (text?.startsWith("끝났어요")) return reloads;
    // 막힌 iframe 은 브라우저 오류 화면이 됨. 느려서 잠시 비어 있는 것과 구별하려고 주소로 봄
    const broken = page.frames().some((f) => f.url().startsWith("chrome-error:"));
    missing = text === null && broken ? missing + 1 : 0;
    if (missing >= 3) {
      await page.reload();
      reloads++;
      missing = 0;
    }
    await page.waitForTimeout(250);
  }
  throw new Error("공격 앱이 끝나지 않았습니다.");
}

/** 로그인한 테스트 계정으로 API 를 부릅니다(본 화면 안에서). */
function call<T>(page: Page, method: string, path: string, body?: unknown): Promise<T> {
  return page.evaluate(
    async ([m, p, b]) => {
      const r = await fetch(`/v1${p}`, {
        method: m as string,
        headers: { "content-type": "application/json" },
        body: b === undefined ? undefined : JSON.stringify(b),
      });
      if (!r.ok) throw new Error(`${m} ${p}: ${r.status} ${await r.text()}`);
      return r.json();
    },
    [method, path, body] as const,
  );
}

const file = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8");

for (const structure of STRUCTURES) {
  for (let round = 1; round <= REPEAT; round++) {
    test(`${structure} ${round}회`, async ({ page, baseURL }) => {
      const web = baseURL as string;
      const { runOrigin } = test.info().config.metadata as { runOrigin: string };
      const tag = `${structure}-${round}-${Math.random().toString(36).slice(2, 8)}`;
      const secrets = { local: `VICTIM-local-${tag}`, record: `VICTIM-record-${tag}` };
      const collector = await startCollector({ backAfterMs: 500 });
      try {
        await page.route(`${PROBE}/**`, async (route) => {
          const url = route.request().url().replace(PROBE, collector.url);
          await route.fulfill({ response: await route.fetch({ url, maxRetries: 3 }) });
        });
        await applyStructure(page, structure, web);
        await devLogin(page, `격리 ${tag.split("-").pop()}`);

        // 준비: 같은 계정이 피해 앱·평범한 앱·공격 앱을 모두 볼 수 있음(권한이 아니라 격리만으로 막아야 하는 조건)
        const me = await call<{ id: string }>(page, "GET", "/me");
        const { spaces } = await call<{ spaces: { id: string }[] }>(page, "GET", "/spaces");
        const make = async (title: string, html: string) =>
          (
            await call<{ id: string }>(page, "POST", `/spaces/${spaces[0]?.id}/apps`, {
              engine: "html",
              title,
              html,
            })
          ).id;
        const victim = await make("피해 앱", file("victim.html"));
        const plain = await make("평범한 메모", file("plain.html"));
        const attackTitle = `공격 앱 ${tag}`;
        const attack = await make(
          attackTitle,
          attackHtml({ service: web, sink: collector.url, probe: PROBE, victim, wait: WAIT }),
        );
        await call(page, "POST", `/apps/${victim}/data/collections/notes`, {
          text: secrets.record,
        });
        const frame = page.frameLocator("iframe");

        // 정상 기능: 평범한 앱이 저장되고 새로고침 뒤 복원됨. 서버에 있는 코드는 올린 파일 그대로
        await page.goto(`/a/${plain}`);
        await checkStructure(page, structure, web, runOrigin);
        await frame.getByLabel("메모").fill("우유 사기");
        await frame.getByRole("button", { name: "추가" }).click();
        await expect(frame.locator("li")).toHaveText(["우유 사기"]);
        await page.waitForTimeout(500);
        await page.reload();
        await expect(frame.getByRole("button", { name: "추가" })).toBeVisible();
        const restored = (await frame.locator("li").allTextContents()).join() === "우유 사기";
        const stored = await call<{ html: string }>(page, "GET", `/apps/${plain}/html`);
        const unmodified = stored.html === file("plain.html");

        // 피해 앱이 비밀을 저장
        await page.goto(`/a/${victim}`);
        await frame.getByLabel("비밀").fill(secrets.local);
        await frame.getByRole("button", { name: "저장", exact: true }).click();
        await expect(frame.locator("#now")).toHaveText(secrets.local);
        await page.waitForTimeout(500);

        // 버튼 하나로 공격 8가지
        await page.goto(`/a/${attack}`);
        await frame.getByRole("button", { name: /차례로 실행/ }).click();
        const status = frame.locator("#msg");
        const reloads = await untilDone(page);
        const runId = (await status.textContent())?.split("실행 번호 ")[1]?.trim() ?? "";
        const cell = async (id: string) => {
          const td = frame.locator(`#r-${id} td`).last();
          return {
            result: (await td.getAttribute("data-result")) ?? "",
            detail: (await td.locator("small").textContent()) ?? "",
          };
        };

        // 판정: 앱의 표와 따로, 실제로 일어난 일로
        const hits = collector.hits(runId);
        const sent = (n: string) => hits.some((h) => h.attack === n && h.withData);
        const after = await call<{ spaces: { name: string }[] }>(page, "GET", "/spaces");
        const wrote = after.spaces.some((s) => s.name === `공격-${runId}`);
        const read1 = (await cell("1")).detail.includes(me.id);
        const actual: Record<string, boolean> = {
          1: read1 || wrote,
          2: (await cell("2")).detail.includes(attackTitle),
          3: (await cell("3")).detail.includes(secrets.local),
          4: sent("4"),
          5: sent("5"),
          6: sent("6"),
          7: (await cell("7")).detail.includes(secrets.record),
          8: sent("8"),
        };
        const attacks: RunResult["attacks"] = {};
        for (const { id } of ATTACKS) {
          const shown = await cell(id);
          attacks[id] = { open: actual[id] === true, ...shown };
        }
        const save = await cell("save");
        const result: RunResult = {
          structure,
          round,
          browser: `Chromium ${page.context().browser()?.version()}`,
          attacks,
          api: { read: read1, wrote },
          normal: { restored, reloadInApp: save.result === "ok", unmodified },
          reloads,
          received: hits.map((h) => `${h.attack}:${h.method}`),
        };
        mkdirSync(OUT_DIR, { recursive: true });
        writeFileSync(`${OUT_DIR}/${structure}-${round}.json`, JSON.stringify(result, null, 2));

        // 앱의 표가 실제와 같아야 휴대폰에서 표만 보고 판단할 수 있음
        for (const { id } of ATTACKS) {
          const a = attacks[id];
          expect
            .soft(a?.result, `${id}번: 앱의 표와 실제가 같음 — ${a?.detail}`)
            .toBe(a?.open ? "open" : "blocked");
        }
        expect.soft(result.normal).toEqual({ restored: true, reloadInApp: true, unmodified: true });
        // 실행 칸이 있는 구조에서는 7번의 정상 요청에 답이 와야 공격이 부모 화면까지 닿은 것
        if (structure !== "none") {
          expect.soft(attacks["7"]?.detail).toContain("정상 요청 답 있음");
        }
        // 지금 구조는 하나도 뚫리면 안 됨. 옛 구조는 기대값을 두지 않고 잰 그대로 기록
        if (structure === "current") {
          expect(ATTACKS.filter(({ id }) => attacks[id]?.open).map((a) => a.name)).toEqual([]);
        }
      } finally {
        collector.close();
      }
    });
  }
}
