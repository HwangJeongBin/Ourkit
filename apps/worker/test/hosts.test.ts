import { describe, expect, it } from "vitest";
import { routeFor } from "../src/hosts";

const WEB = "https://ourkit.app";
const RUN = "https://ourkit.ourkit-dev.workers.dev";
const at = (u: string, method = "GET", run: string | undefined = RUN) =>
  routeFor(new URL(u), method, WEB, run);

describe("본 주소·실행 주소 나누기(4-4)", () => {
  it("본 주소: API·링크 미리보기·정적 파일은 그대로", () => {
    expect(at(`${WEB}/v1/me`)).toBe("api");
    expect(at(`${WEB}/health`)).toBe("api");
    expect(at(`${WEB}/l/abc`)).toBe("web");
    expect(at(`${WEB}/i/abc`)).toBe("web");
    expect(at(`${WEB}/run/space/1`)).toBe("web");
    expect(at(`${WEB}/`)).toBe("assets");
    expect(at(`${WEB}/s/123/new`)).toBe("assets");
  });

  it("본 주소의 실행 칸은 실행 주소로 넘김 — 직접 만든 코드가 본 주소에서 돌지 않게", () => {
    expect(at(`${WEB}/run/h/TICKET?parent=x`)).toEqual({
      redirect: `${RUN}/run/h/TICKET?parent=x`,
      status: 302,
    });
  });

  it("실행 주소: 실행 칸과 API(설치된 앱)만 받음", () => {
    expect(at(`${RUN}/run/h/TICKET`)).toBe("web");
    expect(at(`${RUN}/v1/me`)).toBe("api");
    expect(at(`${RUN}/v1/apps/1`, "POST")).toBe("api");
  });

  it("실행 주소: 카카오 로그인 시작은 본 주소에서(쿠키가 콜백과 같은 주소에 있어야 함)", () => {
    expect(at(`${RUN}/v1/auth/kakao/start?client=app&challenge=c`)).toEqual({
      redirect: `${WEB}/v1/auth/kakao/start?client=app&challenge=c`,
      status: 302,
    });
  });

  it("실행 주소: 화면·옛 초대·공유 링크는 본 주소로 영구 이동", () => {
    expect(at(`${RUN}/`)).toEqual({ redirect: `${WEB}/`, status: 301 });
    expect(at(`${RUN}/l/tok?x=1`)).toEqual({ redirect: `${WEB}/l/tok?x=1`, status: 301 });
    expect(at(`${RUN}/i/tok`)).toEqual({ redirect: `${WEB}/i/tok`, status: 301 });
    expect(at(`${RUN}/me`, "HEAD")).toEqual({ redirect: `${WEB}/me`, status: 301 });
    expect(at(`${RUN}/me`, "POST")).toBe("not_found");
  });

  it("실행 주소가 없거나(개발) 다른 주소(localhost)면 예전처럼 한 주소에서 다 냄", () => {
    expect(routeFor(new URL(`${WEB}/run/h/TICKET`), "GET", WEB)).toBe("web");
    expect(at("http://localhost:8787/run/h/TICKET")).toBe("web");
    expect(at("http://localhost:8787/")).toBe("assets");
    expect(at("http://localhost:8787/v1/me")).toBe("api");
  });
});
