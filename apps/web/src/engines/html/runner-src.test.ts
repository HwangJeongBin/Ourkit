import { describe, expect, it } from "vitest";
import { runFrameSrc } from "./runner";

const RUN = "https://ourkit.ourkit-dev.workers.dev";

describe("실행 칸 iframe 주소(4-4)", () => {
  it("별도 실행 주소가 있으면 웹도 그곳에서 열고 부모 출처를 알려 줌", () => {
    expect(
      runFrameSrc("T", { runOrigin: RUN, webOrigin: "", isApp: false, here: "https://ourkit.app" }),
    ).toBe(`${RUN}/run/h/T?parent=https%3A%2F%2Fourkit.app`);
  });

  it("앱도 별도 실행 주소를 씀", () => {
    expect(
      runFrameSrc("T", {
        runOrigin: RUN,
        webOrigin: "https://ourkit.app",
        isApp: true,
        here: "https://localhost",
      }),
    ).toBe(`${RUN}/run/h/T?parent=https%3A%2F%2Flocalhost`);
  });

  it("실행 주소가 없으면 예전처럼: 웹은 같은 주소, 앱은 운영 웹 주소", () => {
    expect(runFrameSrc("T", { runOrigin: "", webOrigin: "", isApp: false, here: "x" })).toBe(
      "/run/h/T",
    );
    expect(
      runFrameSrc("T", {
        runOrigin: "",
        webOrigin: "https://ourkit.app",
        isApp: true,
        here: "https://localhost",
      }),
    ).toBe("https://ourkit.app/run/h/T?parent=https%3A%2F%2Flocalhost");
  });
});
