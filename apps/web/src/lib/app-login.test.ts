import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseAuthReturn, pkcePair, safeAppNext } from "./app-login";

describe("앱 로그인 복귀", () => {
  it("challenge 는 verifier 의 SHA-256(base64url, 43자) — 서버 검사와 같은 값", async () => {
    const { verifier, challenge } = await pkcePair(new Uint8Array(32).fill(7));
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge).toBe(createHash("sha256").update(verifier).digest("base64url"));
    const a = await pkcePair();
    const b = await pkcePair();
    expect(a.verifier).not.toBe(b.verifier);
  });

  it("ourkit://auth 주소만 읽고, next 는 앱 안 경로만", () => {
    expect(parseAuthReturn("ourkit://auth?ticket=abc&next=%2Fs%2F1")).toEqual({
      kind: "ticket",
      ticket: "abc",
      next: "/s/1",
    });
    expect(parseAuthReturn("ourkit://auth?error=kakao_denied&next=%2F%2Fevil.com")).toEqual({
      kind: "error",
      error: "kakao_denied",
      next: "/",
    });
    expect(parseAuthReturn("ourkit://auth?next=%2F")).toMatchObject({ error: "kakao_failed" });
    expect(parseAuthReturn("ourkit://other?ticket=abc")).toBeNull();
    expect(parseAuthReturn("https://evil.com/?ticket=abc")).toBeNull();
    expect(safeAppNext("https://evil.com")).toBe("/");
    expect(safeAppNext("/\\evil")).toBe("/");
  });
});
