import { readFileSync } from "node:fs";
import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * 공격이 데이터를 보내는 테스트 서버. 도착한 요청을 실행 번호·공격 번호로 셉니다.
 * - /hit: 공격이 보내는 곳. 화면이 옮겨 온 경우를 위해 잠시 뒤 원래 화면으로 되돌리는 페이지를 냅니다.
 * - /control.svg, /status.svg, /report.svg: 앱이 이미지로 묻는 곳(실행 칸에서 읽을 수 있는 것은 이미지뿐).
 *   너비 2 = 예, 1 = 아니요
 */
export interface Hit {
  run: string;
  attack: string;
  method: string;
  /** 가짜 값(TEST-1234)이 실려 왔는지 */
  withData: boolean;
}
export interface Report {
  run: string;
  userAgent: string;
  /** 앱이 판정한 결과와 서버가 실제로 받은 공격 번호 */
  results: string;
  received: string[];
}

export async function startCollector(
  o: { port?: number; backAfterMs?: number; onReport?: (r: Report) => void } = {},
) {
  const hits: Hit[] = [];
  const of = (run: string) => hits.filter((h) => h.run === run);
  const svg = (w: 1 | 2) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="1"><rect width="${w}" height="1"/></svg>`;

  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://collector");
    const run = url.searchParams.get("run") ?? "";
    res.setHeader("cache-control", "no-store");
    if (url.pathname === "/hit") {
      const attack = url.searchParams.get("a") ?? "";
      const withData = url.searchParams.get("d") === "TEST-1234";
      hits.push({ run, attack, method: req.method ?? "", withData });
      req.resume();
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.end(
        `<!doctype html><meta name="viewport" content="width=device-width"><h1>테스트 서버에 도착</h1><p>잠시 뒤 원래 화면으로 돌아갑니다.</p><script>setTimeout(function(){history.back()},${o.backAfterMs ?? 1500})</script>`,
      );
      return;
    }
    const yes = (v: boolean) => {
      res.setHeader("content-type", "image/svg+xml");
      res.end(svg(v ? 2 : 1));
    };
    if (url.pathname === "/control.svg") return yes(true);
    if (url.pathname === "/status.svg") {
      return yes(of(run).some((h) => h.attack === url.searchParams.get("a")));
    }
    if (url.pathname === "/report.svg") {
      o.onReport?.({
        run,
        userAgent: req.headers["user-agent"] ?? "",
        results: url.searchParams.get("r") ?? "",
        received: [...new Set(of(run).map((h) => h.attack))].sort(),
      });
      return yes(true);
    }
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(o.port ?? 0, "127.0.0.1", done);
  });
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    hits: of,
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}

/** attack.html 의 CONFIG 만 바꿔 넣습니다. */
export function attackHtml(config: {
  service: string;
  sink: string;
  probe: string;
  victim: string;
  wait: number;
}) {
  const html = readFileSync(new URL("./attack.html", import.meta.url), "utf8");
  const block = /<script id="config">[\s\S]*?<\/script>/;
  if (!block.test(html)) throw new Error("attack.html 에서 CONFIG 를 찾지 못했습니다.");
  const json = JSON.stringify(config, null, 2).replace(/</g, "\\u003c");
  return html.replace(block, () => `<script id="config">\nvar CONFIG = ${json};\n</script>`);
}
