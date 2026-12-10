import type { webcrypto } from "node:crypto";
import { describe, expect, it } from "vitest";
import { fcmSender, parseServiceAccount, pushTokenCrypto } from "../src/lib/push";

describe("알림 토큰 암호화", () => {
  it("풀면 원래 토큰, 다른 키·망가진 값은 null", async () => {
    const a = pushTokenCrypto("a".repeat(40));
    const enc = await a.encrypt("token-123");
    expect(enc).not.toContain("token-123");
    expect(await a.encrypt("token-123")).not.toBe(enc);
    expect(await a.decrypt(enc)).toBe("token-123");
    expect(await pushTokenCrypto("b".repeat(40)).decrypt(enc)).toBeNull();
    expect(await a.decrypt("garbage")).toBeNull();
  });
});

async function serviceAccount() {
  const pair = (await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  )) as webcrypto.CryptoKeyPair;
  const der = Buffer.from(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const pem = `-----BEGIN PRIVATE KEY-----\n${der.toString("base64")}\n-----END PRIVATE KEY-----\n`;
  return {
    json: JSON.stringify({
      project_id: "ourkit-test",
      client_email: "push@ourkit-test.iam.gserviceaccount.com",
      private_key: pem,
    }),
    publicKey: pair.publicKey,
  };
}

describe("FCM 보내기", () => {
  it("서명한 JWT 로 토큰을 받아 FCM 에 보내고, 토큰은 재사용", async () => {
    const sa = await serviceAccount();
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.startsWith("https://oauth2.googleapis.com/token")) {
        return Response.json({ access_token: "AT", expires_in: 3600 });
      }
      return Response.json({ name: "projects/ourkit-test/messages/1" });
    }) as typeof fetch;
    const s = fcmSender(sa.json, fetchFn, () => new Date("2026-12-10T00:00:00Z"));
    const msg = { title: "우리 셋", body: "하니님이 들어왔어요", path: "/s/x" };
    expect(await s.send("dev-token", "android", msg)).toBe("ok");
    expect(await s.send("dev-token", "ios", msg)).toBe("ok");

    const oauth = calls.filter((c) => c.url.startsWith("https://oauth2"));
    expect(oauth).toHaveLength(1);
    const form = new URLSearchParams(String(oauth[0]?.init.body));
    const [h, p, sig] = (form.get("assertion") ?? "").split(".");
    const ok = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      sa.publicKey,
      Buffer.from(sig ?? "", "base64url"),
      new TextEncoder().encode(`${h}.${p}`),
    );
    expect(ok).toBe(true);
    const claims = JSON.parse(Buffer.from(p ?? "", "base64url").toString());
    expect(claims).toMatchObject({
      iss: "push@ourkit-test.iam.gserviceaccount.com",
      aud: "https://oauth2.googleapis.com/token",
      scope: "https://www.googleapis.com/auth/firebase.messaging",
    });

    const send = calls.filter((c) => c.url.includes("fcm.googleapis.com"));
    expect(send[0]?.url).toBe("https://fcm.googleapis.com/v1/projects/ourkit-test/messages:send");
    expect((send[0]?.init.headers as Record<string, string>).authorization).toBe("Bearer AT");
    expect(JSON.parse(String(send[0]?.init.body)).message).toMatchObject({
      token: "dev-token",
      notification: { title: "우리 셋", body: "하니님이 들어왔어요" },
      data: { path: "/s/x" },
    });
  });

  it("없는 기기는 gone, 그 밖의 실패는 error", async () => {
    const sa = await serviceAccount();
    let status = 404;
    const fetchFn = (async (url: string) =>
      url.startsWith("https://oauth2")
        ? Response.json({ access_token: "AT", expires_in: 3600 })
        : new Response(JSON.stringify({ error: { status: "NOT_FOUND" } }), {
            status,
          })) as typeof fetch;
    const s = fcmSender(sa.json, fetchFn);
    const msg = { title: "t", body: "b", path: "/" };
    expect(await s.send("x", "android", msg)).toBe("gone");
    status = 500;
    expect(await s.send("x", "android", msg)).toBe("error");
  });

  it("서비스 계정 형식이 틀리면 거부", () => {
    expect(() => parseServiceAccount("{}")).toThrow();
  });
});
