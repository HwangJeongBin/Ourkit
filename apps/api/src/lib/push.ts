import type { PushPlatform } from "@ourkit/schema";

/**
 * 휴대폰 알림 보내기(4-3). FCM HTTP v1 하나로 Android·iOS 모두 보냅니다(iOS 는 APNs 키를 Firebase 에 등록).
 * 서비스 계정 키(비밀 값 FCM_SERVICE_ACCOUNT)로 Google 토큰을 직접 서명해 받습니다(WebCrypto, 외부 라이브러리 없음).
 */
export interface PushMessage {
  title: string;
  body: string;
  /** 알림을 누르면 열 앱 안 경로(/a/…, /s/…) */
  path: string;
  /** 사용 기록(push_open)용 알림 종류: added·updated·member */
  kind?: string;
}

/** ok: 보냄, gone: 더는 없는 기기(지움), error: 잠깐의 실패(그대로 둠) */
export type PushResult = "ok" | "gone" | "error";

export interface PushSender {
  send(token: string, platform: PushPlatform, msg: PushMessage): Promise<PushResult>;
}

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

export function parseServiceAccount(json: string): ServiceAccount {
  const v = JSON.parse(json) as Partial<ServiceAccount>;
  if (!v.project_id || !v.client_email || !v.private_key?.includes("PRIVATE KEY")) {
    throw new Error(
      "FCM_SERVICE_ACCOUNT 형식이 맞지 않습니다(project_id, client_email, private_key).",
    );
  }
  return v as ServiceAccount;
}

const b64url = (bytes: ArrayBuffer | Uint8Array) =>
  Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).toString("base64url");

async function signJwt(sa: ServiceAccount, nowSec: number): Promise<string> {
  const pem = sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    Buffer.from(pem, "base64"),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const enc = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: nowSec,
    exp: nowSec + 3600,
  })}`;
  const sig = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned),
  );
  return `${unsigned}.${b64url(sig)}`;
}

export function fcmSender(
  serviceAccountJson: string,
  fetchFn: typeof fetch = fetch,
  now: () => Date = () => new Date(),
): PushSender {
  const sa = parseServiceAccount(serviceAccountJson);
  // isolate 하나에서 1시간짜리 토큰을 다시 씀(만료 5분 전에 새로 받음)
  let access: { token: string; until: number } | null = null;

  async function accessToken(): Promise<string> {
    const t = now().getTime();
    if (access && access.until > t) return access.token;
    const res = await fetchFn("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: await signJwt(sa, Math.floor(t / 1000)),
      }),
    });
    if (!res.ok) throw new Error(`Google 토큰 응답 ${res.status}`);
    const body = (await res.json()) as { access_token: string; expires_in: number };
    access = { token: body.access_token, until: t + (body.expires_in - 300) * 1000 };
    return access.token;
  }

  return {
    async send(token, _platform, msg) {
      try {
        const res = await fetchFn(
          `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`,
          {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${await accessToken()}`,
            },
            body: JSON.stringify({
              message: {
                token,
                notification: { title: msg.title, body: msg.body },
                data: { path: msg.path, ...(msg.kind && { kind: msg.kind }) },
                android: { priority: "HIGH" },
                apns: { payload: { aps: { sound: "default" } } },
              },
            }),
          },
        );
        if (res.ok) return "ok";
        const text = await res.text();
        // 앱을 지웠거나 토큰이 바뀐 기기: 다시 보내지 않게 지움
        if (
          res.status === 404 ||
          /UNREGISTERED|SENDER_ID_MISMATCH|registration token/i.test(text)
        ) {
          return "gone";
        }
        if (res.status === 401) access = null;
        // 응답 본문에는 토큰이 없고 오류 이유만 있음(앞부분만)
        console.warn(`[push] FCM 응답 ${res.status} ${text.slice(0, 300)}`);
        return "error";
      } catch (e) {
        console.warn("[push] 보내기 실패", e instanceof Error ? e.message : e);
        return "error";
      }
    },
  };
}

/**
 * FCM 토큰 암호화(AES-GCM). 키는 비밀 값에서 HKDF 로 뽑습니다(새 비밀 값을 늘리지 않으려고).
 * 비밀 값을 바꾸면 예전 토큰은 풀리지 않아 지워지고, 앱이 다음에 켜질 때 다시 등록합니다.
 */
export function pushTokenCrypto(secret: string) {
  const key = (async () => {
    const base = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      "HKDF",
      false,
      ["deriveKey"],
    );
    return crypto.subtle.deriveKey(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: new Uint8Array(0),
        info: new TextEncoder().encode("ourkit push token v1"),
      },
      base,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  })();
  return {
    async encrypt(token: string): Promise<string> {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        await key,
        new TextEncoder().encode(token),
      );
      return `${b64url(iv)}.${b64url(ct)}`;
    },
    /** 풀 수 없으면 null */
    async decrypt(enc: string): Promise<string | null> {
      const [iv, ct] = enc.split(".");
      if (!iv || !ct) return null;
      try {
        const pt = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: Buffer.from(iv, "base64url") },
          await key,
          Buffer.from(ct, "base64url"),
        );
        return new TextDecoder().decode(pt);
      } catch {
        return null;
      }
    },
  };
}
