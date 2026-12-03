import {
  AcceptInviteResult,
  ApiErrorBody,
  type CreateSpaceInput,
  CreatedInvite,
  type DevLoginInput,
  type ErrorCode,
  InvitePreview,
  LeaveSpaceResult,
  LoginResult,
  Me,
  Ok,
  Space,
  SpaceList,
  SpaceMemberList,
  type UpdateMeInput,
  type UpdateSpaceInput,
} from "@ourkit/schema";
import type { ZodType, ZodTypeDef } from "zod";
import type { FetchLike } from "./fetch-types";

/**
 * 인증 방식.
 * - cookie: 웹. 브라우저가 httpOnly 세션 쿠키를 붙입니다.
 * - bearer: 네이티브 앱, Capacitor, WebView. 토큰을 Authorization 헤더로 보냅니다.
 */
export type AuthAdapter =
  | { kind: "cookie" }
  | { kind: "bearer"; getToken: () => string | null | Promise<string | null> };

export interface OurkitClientOptions {
  /** 예: https://api.ourkit.example (끝에 /v1 은 붙이지 않음) */
  baseUrl: string;
  auth: AuthAdapter;
  fetch?: FetchLike;
}

export class OurkitApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | "network" | "invalid_response",
    message: string,
  ) {
    super(message);
    this.name = "OurkitApiError";
  }
}

export const API_VERSION = "v1";

export function createOurkitClient(options: OurkitClientOptions) {
  const base = `${options.baseUrl.replace(/\/+$/, "")}/${API_VERSION}`;
  const doFetch: FetchLike =
    options.fetch ?? ((globalThis as unknown as { fetch: FetchLike }).fetch as FetchLike);

  async function request<T>(
    method: string,
    path: string,
    schema: ZodType<T, ZodTypeDef, unknown>,
    body?: unknown,
  ): Promise<T> {
    const headers: Record<string, string> = { accept: "application/json" };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (options.auth.kind === "bearer") {
      const token = await options.auth.getToken();
      if (token) headers.authorization = `Bearer ${token}`;
    }

    let res: Awaited<ReturnType<FetchLike>>;
    try {
      res = await doFetch(`${base}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: options.auth.kind === "cookie" ? "include" : "omit",
      });
    } catch (e) {
      throw new OurkitApiError(0, "network", e instanceof Error ? e.message : String(e));
    }

    const text = await res.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      throw new OurkitApiError(res.status, "invalid_response", "응답을 해석할 수 없습니다.");
    }

    if (!res.ok) {
      const parsed = ApiErrorBody.safeParse(json);
      if (parsed.success) {
        throw new OurkitApiError(res.status, parsed.data.error.code, parsed.data.error.message);
      }
      throw new OurkitApiError(res.status, "invalid_response", `HTTP ${res.status}`);
    }

    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new OurkitApiError(res.status, "invalid_response", parsed.error.message);
    }
    return parsed.data;
  }

  const seg = encodeURIComponent;

  return {
    auth: {
      /** 웹 전용: 카카오 로그인 시작 URL. auto=true 면 카카오톡 인앱 자동 로그인(prompt=none) 시도. */
      kakaoStartUrl(params: { next?: string; auto?: boolean } = {}) {
        const q: string[] = [];
        if (params.next) q.push(`next=${seg(params.next)}`);
        if (params.auto) q.push("auto=1");
        return `${base}/auth/kakao/start${q.length ? `?${q.join("&")}` : ""}`;
      },
      devLogin: (input: DevLoginInput) => request("POST", "/auth/dev-login", LoginResult, input),
      logout: () => request("POST", "/auth/logout", Ok, {}),
    },
    me: {
      get: () => request("GET", "/me", Me),
      update: (input: UpdateMeInput) => request("PATCH", "/me", Me, input),
    },
    spaces: {
      list: () => request("GET", "/spaces", SpaceList),
      create: (input: CreateSpaceInput) => request("POST", "/spaces", Space, input),
      get: (spaceId: string) => request("GET", `/spaces/${seg(spaceId)}`, Space),
      update: (spaceId: string, input: UpdateSpaceInput) =>
        request("PATCH", `/spaces/${seg(spaceId)}`, Space, input),
      members: (spaceId: string) =>
        request("GET", `/spaces/${seg(spaceId)}/members`, SpaceMemberList),
      leave: (spaceId: string) =>
        request("POST", `/spaces/${seg(spaceId)}/leave`, LeaveSpaceResult, {}),
      createInvite: (spaceId: string) =>
        request("POST", `/spaces/${seg(spaceId)}/invites`, CreatedInvite, {}),
      revokeInvite: (spaceId: string, inviteId: string) =>
        request("DELETE", `/spaces/${seg(spaceId)}/invites/${seg(inviteId)}`, Ok),
    },
    invites: {
      preview: (token: string) => request("GET", `/invites/${seg(token)}`, InvitePreview),
      accept: (token: string) =>
        request("POST", `/invites/${seg(token)}/accept`, AcceptInviteResult, {}),
    },
  };
}

export type OurkitClient = ReturnType<typeof createOurkitClient>;
