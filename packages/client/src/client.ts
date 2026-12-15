import {
  AcceptInviteResult,
  AdminStoreDetail,
  type AdminStoreFilter,
  AdminStoreList,
  ApiErrorBody,
  AppDetail,
  AppEditorList,
  AppList,
  type AppLoginInput,
  AppRecord,
  type CreateAppInput,
  type CreateSpaceInput,
  CreatedInvite,
  DataMemberList,
  type DealInput,
  DealResult,
  type DevLoginInput,
  type ErrorCode,
  ErrorReportCreated,
  type ErrorReportInput,
  type EventBatch,
  EventBatchResult,
  FeedbackCreated,
  type FeedbackInput,
  FeedbackReplyList,
  FixedErrorReportList,
  HtmlSource,
  HtmlUploadResult,
  HtmlVersionList,
  InvitePreview,
  type JoinLinkInput,
  JoinLinkResult,
  type KvScope,
  KvValue,
  LeaveSpaceResult,
  LinkAppInfo,
  LinkPreview,
  LinkSettings,
  LiveTicket,
  type LocalItems,
  LocalValue,
  LockedResult,
  LoginResult,
  ManittoResult,
  Me,
  MyStoreItemList,
  Ok,
  PARTICIPANT_HEADER,
  PhotoList,
  PhotoUploadResult,
  type PickInput,
  PickResult,
  PublicPage,
  PushSetting,
  RecordPage,
  type RegisterPushDeviceInput,
  type ReportInput,
  type RestoreHtmlInput,
  type ReviewLoginInput,
  RunTicket,
  ScoreBoard,
  ScoreSubmitResult,
  SecretCheckResult,
  type SetSurpriseInput,
  Space,
  SpaceList,
  SpaceMemberList,
  SpacePage,
  StoreCandidateList,
  StoreResultList,
  type StoreSubmitInput,
  StoreSubmitResult,
  type SubmitScoreInput,
  Template,
  TemplateList,
  type UpdateAppInput,
  type UpdateLinkInput,
  type UpdateMeInput,
  type UpdateSpaceInput,
  type UpdateSpacePageInput,
  type UploadHtmlInput,
} from "@ourkit/schema";
import type { ZodType, ZodTypeDef, z } from "zod";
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
  /** 요청이 실패할 때마다 불립니다(사용 기록 api_fail). 경로에는 실제 id 가 들어 있으니 그대로 남기지 마세요. */
  onFail?: (info: ApiFailInfo) => void;
}

export interface ApiFailInfo {
  method: string;
  /** /v1 뒤 경로(쿼리 포함) */
  path: string;
  /** 연결 실패면 0 */
  status: number;
  code: string;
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

/**
 * 링크 참여자(비회원) 자격 증명을 어디에 둘지.
 * - cookie: 웹. 서버가 이 링크 경로에만 쓰이는 httpOnly 쿠키를 심습니다.
 * - header: 앱·WebView. join 이 돌려준 토큰을 저장해 두고 x-ourkit-participant 헤더로 보냅니다.
 */
export type ParticipantAdapter =
  | { kind: "cookie" }
  | {
      kind: "header";
      getToken: () => string | null | Promise<string | null>;
      setToken: (token: string) => void | Promise<void>;
    };

/** JSON 대신 바이트를 그대로 보낼 때(사진) */
interface RawBody {
  raw: Uint8Array;
  type: string;
}

interface RequestOpts {
  /** 멤버 인증 대신 링크 참여자 인증으로 보냄 */
  participant?: ParticipantAdapter;
  /** 인증 없이 보냄(공개 정보) */
  anonymous?: boolean;
  /** 페이지가 닫혀도 끝까지 보냄(본문 64KB 이하일 때만 쓰세요) */
  keepalive?: boolean;
}

export function createOurkitClient(options: OurkitClientOptions) {
  const base = `${options.baseUrl.replace(/\/+$/, "")}/${API_VERSION}`;
  const doFetch: FetchLike =
    options.fetch ?? ((globalThis as unknown as { fetch: FetchLike }).fetch as FetchLike);

  const isRaw = (b: unknown): b is RawBody =>
    typeof b === "object" && b !== null && (b as RawBody).raw instanceof Uint8Array;

  async function send(method: string, path: string, body: unknown, opts: RequestOpts) {
    const headers: Record<string, string> = { accept: "application/json" };
    if (isRaw(body)) headers["content-type"] = body.type;
    else if (body !== undefined) headers["content-type"] = "application/json";
    let cookie: boolean;
    if (opts.anonymous) {
      cookie = false;
    } else if (opts.participant) {
      cookie = opts.participant.kind === "cookie";
      if (opts.participant.kind === "header") {
        // 아직 참여 전이면 "new": 헤더가 있어야 서버가 쿠키 없는 요청으로 보고 CSRF 검사를 건너뜁니다.
        headers[PARTICIPANT_HEADER] = (await opts.participant.getToken()) ?? "new";
      }
    } else {
      cookie = options.auth.kind === "cookie";
      if (options.auth.kind === "bearer") {
        const token = await options.auth.getToken();
        if (token) headers.authorization = `Bearer ${token}`;
      }
    }

    let res: Awaited<ReturnType<FetchLike>>;
    try {
      res = await doFetch(`${base}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : isRaw(body) ? body.raw : JSON.stringify(body),
        credentials: cookie ? "include" : "omit",
        ...(opts.keepalive && { keepalive: true }),
      });
    } catch (e) {
      notifyFail(method, path, 0, "network");
      throw new OurkitApiError(0, "network", e instanceof Error ? e.message : String(e));
    }
    return res;
  }

  function notifyFail(method: string, path: string, status: number, code: string) {
    try {
      options.onFail?.({ method, path, status, code });
    } catch {}
  }

  async function fail(res: Awaited<ReturnType<FetchLike>>, path: string): Promise<never> {
    let json: unknown;
    try {
      json = JSON.parse(await res.text());
    } catch {}
    const parsed = ApiErrorBody.safeParse(json);
    notifyFail(
      "GET",
      path,
      res.status,
      parsed.success ? parsed.data.error.code : "invalid_response",
    );
    if (parsed.success) {
      throw new OurkitApiError(res.status, parsed.data.error.code, parsed.data.error.message);
    }
    throw new OurkitApiError(res.status, "invalid_response", `HTTP ${res.status}`);
  }

  async function request<T>(
    method: string,
    path: string,
    schema: ZodType<T, ZodTypeDef, unknown>,
    body?: unknown,
    opts: RequestOpts = {},
  ): Promise<T> {
    const res = await send(method, path, body, opts);
    const text = await res.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      throw new OurkitApiError(res.status, "invalid_response", "응답을 해석할 수 없습니다.");
    }

    if (!res.ok) {
      const parsed = ApiErrorBody.safeParse(json);
      notifyFail(
        method,
        path,
        res.status,
        parsed.success ? parsed.data.error.code : "invalid_response",
      );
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

  /** 바이트로 받는 GET(사진). */
  async function requestBytes(path: string, opts: RequestOpts = {}) {
    const res = await send("GET", path, undefined, opts);
    if (!res.ok) return fail(res, path);
    if (!res.arrayBuffer) {
      throw new OurkitApiError(
        res.status,
        "invalid_response",
        "이 환경에서는 사진을 받을 수 없어요.",
      );
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    const type = res.headers?.get("content-type") ?? "application/octet-stream";
    return { bytes, type };
  }

  const seg = encodeURIComponent;

  /** 앱 데이터 표면(엔진·나중의 사용자 앱 SDK 가 쓰는 storage / collection). 멤버와 링크 참여자가 같은 모양입니다. */
  function dataApi(prefix: string, opts: RequestOpts = {}) {
    const kv = (scope: KvScope, key: string) => `${prefix}/kv/${scope}/${seg(key)}`;
    const col = (name: string) => `${prefix}/collections/${seg(name)}`;
    return {
      storage: {
        /** scope: shared(앱 공용, 쓰기는 만든 사람·편집자) | me(나만) */
        get: (key: string, scope: KvScope = "shared") =>
          request("GET", kv(scope, key), KvValue, undefined, opts),
        /** value 가 null 이면 지웁니다. */
        set: (key: string, value: unknown, scope: KvScope = "shared") =>
          request("PUT", kv(scope, key), KvValue, { value }, opts),
      },
      collection: (name: string) => ({
        /** after 를 주면 그 뒤로 바뀐 기록(삭제 표시 포함)만 받습니다. */
        list: (q: { after?: string | null; limit?: number } = {}) => {
          const params: string[] = [];
          if (q.after) params.push(`after=${seg(q.after)}`);
          if (q.limit) params.push(`limit=${q.limit}`);
          const qs = params.length ? `?${params.join("&")}` : "";
          return request("GET", `${col(name)}${qs}`, RecordPage, undefined, opts);
        },
        add: (data: Record<string, unknown>) => request("POST", col(name), AppRecord, data, opts),
        update: (recordId: string, patch: Record<string, unknown>) =>
          request("PATCH", `${col(name)}/${seg(recordId)}`, AppRecord, patch, opts),
        remove: (recordId: string) =>
          request("DELETE", `${col(name)}/${seg(recordId)}`, Ok, undefined, opts),
      }),
    };
  }

  /** HTML 앱 연결 다리(2-3)가 쓰는 표면. HTML 앱이 아니면 404 입니다. */
  function htmlDataApi(prefix: string, opts: RequestOpts = {}) {
    return {
      /** localStorage 대체품(사람마다 하나). 통째로 바꾸고, 빈 객체면 지웁니다. */
      local: {
        get: () => request("GET", `${prefix}/local`, LocalValue, undefined, opts),
        set: (items: LocalItems, o: { keepalive?: boolean } = {}) =>
          request("PUT", `${prefix}/local`, LocalValue, { items }, { ...opts, ...o }),
      },
      members: () => request("GET", `${prefix}/members`, DataMemberList, undefined, opts),
      scores: (name: string) => {
        const p = `${prefix}/scores/${seg(name)}`;
        return {
          submit: (input: SubmitScoreInput) => request("POST", p, ScoreSubmitResult, input, opts),
          /** lowerIsBetter 를 주지 않으면 최근 제출의 방향을 따릅니다. */
          top: (q: { n?: number; lowerIsBetter?: boolean } = {}) => {
            const params: string[] = [];
            if (q.n !== undefined) params.push(`n=${q.n}`);
            if (q.lowerIsBetter !== undefined)
              params.push(`order=${q.lowerIsBetter ? "asc" : "desc"}`);
            const qs = params.length ? `?${params.join("&")}` : "";
            return request("GET", `${p}${qs}`, ScoreBoard, undefined, opts);
          },
        };
      },
      /** 비밀 정답 확인(맞았는지만). 사람·키마다 분당 10회. */
      secret: (key: string) => ({
        check: (answer: string) =>
          request(
            "POST",
            `${prefix}/secrets/${seg(key)}/check`,
            SecretCheckResult,
            { answer },
            opts,
          ),
      }),
      /** 잠긴 내용. 조건(날짜·정답)이 맞으면 content, 아니면 언제·무엇이 필요한지 */
      locked: (key: string) => ({
        open: () => request("GET", `${prefix}/locked/${seg(key)}`, LockedResult, undefined, opts),
      }),
      /** 사진(⑤): 공간 멤버만. 올리기는 JPEG·PNG·WebP 1MB 까지, 지우기는 올린 사람·앱 만든 사람. */
      photos: {
        list: () => request("GET", `${prefix}/photos`, PhotoList, undefined, opts),
        upload: (bytes: Uint8Array, type: string) =>
          request("POST", `${prefix}/photos`, PhotoUploadResult, { raw: bytes, type }, opts),
        get: (photoId: string) => requestBytes(`${prefix}/photos/${seg(photoId)}`, opts),
        remove: (photoId: string) =>
          request("DELETE", `${prefix}/photos/${seg(photoId)}`, Ok, undefined, opts),
      },
      /** 공정한 뽑기·마니또. 처음 한 번 서버가 뽑아 고정하고, 다시 뽑기(reset)는 만든 사람만. */
      draws: (key: string) => {
        const p = `${prefix}/draws/${seg(key)}`;
        return {
          /** 마니또: 내가 챙길 사람 이름만(공간 멤버만) */
          manitto: () => request("POST", `${p}/manitto`, ManittoResult, {}, opts),
          pick: (input: PickInput) => request("POST", `${p}/pick`, PickResult, input, opts),
          /** 역할 나눠 주기: 내 카드만(공간 멤버만) */
          deal: (input: DealInput) => request("POST", `${p}/deal`, DealResult, input, opts),
          reset: () => request("DELETE", p, Ok, undefined, opts),
        };
      },
    };
  }

  return {
    auth: {
      /**
       * 카카오 로그인 시작 URL. auto=true 면 카카오톡 인앱 자동 로그인(prompt=none) 시도.
       * 앱은 challenge(PKCE S256)를 넘겨 시스템 브라우저로 열고, 돌아온 표를 appLogin 으로 바꿉니다.
       */
      kakaoStartUrl(params: { next?: string; auto?: boolean; appChallenge?: string } = {}) {
        const q: string[] = [];
        if (params.next) q.push(`next=${seg(params.next)}`);
        if (params.auto) q.push("auto=1");
        if (params.appChallenge) q.push(`client=app&challenge=${seg(params.appChallenge)}`);
        return `${base}/auth/kakao/start${q.length ? `?${q.join("&")}` : ""}`;
      },
      devLogin: (input: DevLoginInput) => request("POST", "/auth/dev-login", LoginResult, input),
      /** 스토어 심사용 로그인(운영에 코드가 있을 때만) */
      reviewLogin: (input: ReviewLoginInput) =>
        request("POST", "/auth/review-login", LoginResult, input),
      /** 앱: ourkit://auth?ticket= 로 받은 로그인 표 + verifier → sessionToken */
      appLogin: (input: AppLoginInput) => request("POST", "/auth/app-login", LoginResult, input),
      logout: () => request("POST", "/auth/logout", Ok, {}),
    },
    me: {
      get: () => request("GET", "/me", Me),
      update: (input: UpdateMeInput) => request("PATCH", "/me", Me, input),
      /** 생년월일 넣기(한 번만). 만 14세 미만이면 under_14 오류와 함께 계정이 지워집니다. */
      setBirthDate: (birthDate: string) => request("POST", "/me/birth-date", Me, { birthDate }),
      /** 회원 탈퇴. 공간을 모두 나가고 로그인 수단·세션을 지웁니다(남긴 기록은 '탈퇴한 사용자'로). */
      remove: () => request("DELETE", "/me", Ok, { confirm: true }),
    },
    spaces: {
      list: () => request("GET", "/spaces", SpaceList),
      create: (input: z.input<typeof CreateSpaceInput>) => request("POST", "/spaces", Space, input),
      get: (spaceId: string) => request("GET", `/spaces/${seg(spaceId)}`, Space),
      update: (spaceId: string, input: z.input<typeof UpdateSpaceInput>) =>
        request("PATCH", `/spaces/${seg(spaceId)}`, Space, input),
      members: (spaceId: string) =>
        request("GET", `/spaces/${seg(spaceId)}/members`, SpaceMemberList),
      leave: (spaceId: string) =>
        request("POST", `/spaces/${seg(spaceId)}/leave`, LeaveSpaceResult, {}),
      createInvite: (spaceId: string) =>
        request("POST", `/spaces/${seg(spaceId)}/invites`, CreatedInvite, {}),
      revokeInvite: (spaceId: string, inviteId: string) =>
        request("DELETE", `/spaces/${seg(spaceId)}/invites/${seg(inviteId)}`, Ok),
      /** 공개 공간 대표 페이지(/p/…). 켜기·끄기는 소유자만. */
      page: {
        get: (spaceId: string) => request("GET", `/spaces/${seg(spaceId)}/page`, SpacePage),
        set: (spaceId: string, input: z.input<typeof UpdateSpacePageInput>) =>
          request("PUT", `/spaces/${seg(spaceId)}/page`, SpacePage, input),
      },
      /** 이 공간 알림 끄기(새 기록·새 멤버) */
      push: {
        get: (spaceId: string) => request("GET", `/spaces/${seg(spaceId)}/push`, PushSetting),
        set: (spaceId: string, muted: boolean) =>
          request("PUT", `/spaces/${seg(spaceId)}/push`, PushSetting, { muted }),
      },
    },
    /** 휴대폰 알림 받을 기기(앱만). 로그인 세션에 묶이고, 로그아웃하면 지워집니다. */
    push: {
      register: (input: RegisterPushDeviceInput) => request("POST", "/push/devices", Ok, input),
      unregister: (token: string) => request("DELETE", "/push/devices", Ok, { token }),
    },
    invites: {
      preview: (token: string) => request("GET", `/invites/${seg(token)}`, InvitePreview),
      accept: (token: string) =>
        request("POST", `/invites/${seg(token)}/accept`, AcceptInviteResult, {}),
    },
    templates: {
      list: () => request("GET", "/templates", TemplateList, undefined, { anonymous: true }),
      get: (id: string) =>
        request("GET", `/templates/${seg(id)}`, Template, undefined, { anonymous: true }),
    },
    apps: {
      list: (spaceId: string) => request("GET", `/spaces/${seg(spaceId)}/apps`, AppList),
      create: (spaceId: string, input: CreateAppInput) =>
        request("POST", `/spaces/${seg(spaceId)}/apps`, AppDetail, input),
      get: (appId: string) => request("GET", `/apps/${seg(appId)}`, AppDetail),
      /** input.version 은 마지막으로 읽은 버전. 그사이 바뀌었으면 code=conflict 오류. */
      update: (appId: string, input: UpdateAppInput) =>
        request("PATCH", `/apps/${seg(appId)}`, AppDetail, input),
      remove: (appId: string) => request("DELETE", `/apps/${seg(appId)}`, Ok),
      /** 이 앱의 새 기록 알림 끄기 */
      push: {
        get: (appId: string) => request("GET", `/apps/${seg(appId)}/push`, PushSetting),
        set: (appId: string, muted: boolean) =>
          request("PUT", `/apps/${seg(appId)}/push`, PushSetting, { muted }),
      },
      /** 깜짝 숨김(HTML 앱): 주인공에게는 공개 시각까지 앱이 보이지 않음. 만든 사람·편집자만 */
      surprise: {
        set: (appId: string, input: SetSurpriseInput) =>
          request("PUT", `/apps/${seg(appId)}/surprise`, AppDetail, input),
        clear: (appId: string) => request("DELETE", `/apps/${seg(appId)}/surprise`, AppDetail),
      },
      editors: {
        list: (appId: string) => request("GET", `/apps/${seg(appId)}/editors`, AppEditorList),
        add: (appId: string, userId: string) =>
          request("PUT", `/apps/${seg(appId)}/editors/${seg(userId)}`, Ok),
        remove: (appId: string, userId: string) =>
          request("DELETE", `/apps/${seg(appId)}/editors/${seg(userId)}`, Ok),
      },
      link: {
        get: (appId: string) => request("GET", `/apps/${seg(appId)}/link`, LinkSettings),
        update: (appId: string, input: UpdateLinkInput) =>
          request("PUT", `/apps/${seg(appId)}/link`, LinkSettings, input),
        rotate: (appId: string) =>
          request("POST", `/apps/${seg(appId)}/link/rotate`, LinkSettings, {}),
      },
      /** 공간 멤버로서 앱 데이터에 접근 */
      data: (appId: string) => dataApi(`/apps/${seg(appId)}/data`),
      /** HTML 앱 연결 다리용(localStorage 대체품, 멤버 이름, 점수판) */
      htmlData: (appId: string) => htmlDataApi(`/apps/${seg(appId)}/data`),
      /** HTML 앱(직접 만든 앱). 원문·버전은 만든 사람·편집자만 */
      html: {
        get: (appId: string) => request("GET", `/apps/${seg(appId)}/html`, HtmlSource),
        upload: (appId: string, input: UploadHtmlInput) =>
          request("PUT", `/apps/${seg(appId)}/html`, HtmlUploadResult, input),
        versions: (appId: string) =>
          request("GET", `/apps/${seg(appId)}/html/versions`, HtmlVersionList),
        restore: (appId: string, versionId: string, input: RestoreHtmlInput) =>
          request(
            "POST",
            `/apps/${seg(appId)}/html/versions/${seg(versionId)}/restore`,
            AppDetail,
            input,
          ),
      },
      /** 실행 표 받기. iframe 은 웹의 /run/h/{ticket} 을 엽니다. */
      run: (appId: string) => request("POST", `/apps/${seg(appId)}/run`, RunTicket, {}),
      /** 실시간 연결용 60초 1회용 표(앱 WebView 처럼 WebSocket 에 헤더를 못 붙일 때). `…/live?ticket=` 으로 붙습니다. */
      liveTicket: (appId: string) =>
        request("POST", `/apps/${seg(appId)}/live-ticket`, LiveTicket, {}),
    },
    /** 공유 링크로 들어온 비회원(링크 참여자) */
    link(token: string, participant: ParticipantAdapter = { kind: "cookie" }) {
      const p = `/l/${seg(token)}`;
      const opts = { participant };
      return {
        info: () => request("GET", p, LinkAppInfo, undefined, opts),
        /** 참여(또는 닉네임 변경). header 모드면 받은 토큰을 setToken 으로 저장합니다. */
        async join(input: JoinLinkInput = {}) {
          const r = await request("POST", `${p}/join`, JoinLinkResult, input, opts);
          if (participant.kind === "header") await participant.setToken(r.participantToken);
          return r;
        },
        data: dataApi(`${p}/data`, opts),
        htmlData: htmlDataApi(`${p}/data`, opts),
        /** 기본 템플릿 HTML 앱의 실행 표(참여한 뒤). iframe 은 웹의 /run/h/{ticket} 을 엽니다. */
        run: () => request("POST", `${p}/run`, RunTicket, {}, opts),
        /** 실시간 연결용 60초 1회용 표(참여한 뒤). `…/live?ticket=` 으로 붙습니다. */
        liveTicket: () => request("POST", `${p}/live-ticket`, LiveTicket, {}, opts),
        /** 신고. 참여하지 않았거나 로그인하지 않아도 됩니다. */
        report: (input: ReportInput) => request("POST", `${p}/report`, Ok, input, opts),
      };
    },
    /** 공유 링크 미리보기(OG). 로그인·참여 없이 제목·안내·이모지만. */
    linkPreview: (token: string) =>
      request("GET", `/public/l/${seg(token)}/preview`, LinkPreview, undefined, {
        anonymous: true,
      }),
    /** 공개 공간 대표 페이지(/p/…). 로그인 없이. */
    publicPage: (token: string) =>
      request("GET", `/public/p/${seg(token)}`, PublicPage, undefined, { anonymous: true }),
    /** Ourkit에 오류 알리기: 사용자가 눌렀을 때만 오류와 그때의 코드를 보냅니다. */
    errorReports: {
      send: (input: ErrorReportInput) =>
        request("POST", "/error-reports", ErrorReportCreated, input),
      /** 보낸 뒤 한 줄 덧붙이기 */
      comment: (id: string, text: string) =>
        request("POST", `/me/error-reports/${seg(id)}/comment`, Ok, { text }),
      /** 고쳤다고 아직 알려 드리지 않은 것 */
      fixed: () => request("GET", "/me/error-reports/fixed", FixedErrorReportList),
      seen: (id: string) => request("POST", `/me/error-reports/${seg(id)}/seen`, Ok, {}),
    },
    feedback: {
      send: (input: FeedbackInput) => request("POST", "/feedback", FeedbackCreated, input),
      replies: () => request("GET", "/me/feedback/replies", FeedbackReplyList),
      seen: (id: string) => request("POST", `/me/feedback/${seg(id)}/seen`, Ok, {}),
    },
    /** 스토어 2단계: 직접 만든 앱 올리기(docs/store-stage2-design.md) */
    store: {
      /** 앱 메뉴 '스토어에 올리기'. 이미 올린 앱이면 새 버전 신청 */
      submit: (appId: string, input: StoreSubmitInput) =>
        request("POST", `/apps/${seg(appId)}/store`, StoreSubmitResult, input),
      /** 스토어 '내 앱 올리기'에서 고를 내 앱 */
      candidates: () => request("GET", "/me/store-candidates", StoreCandidateList),
      mine: () => request("GET", "/me/store", MyStoreItemList),
      remove: (id: string) => request("DELETE", `/me/store/${seg(id)}`, Ok),
      results: () => request("GET", "/me/store/results", StoreResultList),
      seen: (id: string) => request("POST", `/me/store/results/${seg(id)}/seen`, Ok, {}),
      report: (id: string, input: ReportInput) =>
        request("POST", `/store/${seg(id)}/report`, Ok, input),
    },
    /** 운영자 검수함(ADMIN_USER_IDS). 운영자가 아니면 모두 not_found */
    admin: {
      me: () => request("GET", "/admin/me", Ok),
      list: (filter: AdminStoreFilter) =>
        request("GET", `/admin/store?filter=${seg(filter)}`, AdminStoreList),
      get: (id: string) => request("GET", `/admin/store/${seg(id)}`, AdminStoreDetail),
      approve: (id: string) => request("POST", `/admin/store/${seg(id)}/approve`, Ok, {}),
      reject: (id: string, reason: string) =>
        request("POST", `/admin/store/${seg(id)}/reject`, Ok, { reason }),
      hide: (id: string) => request("POST", `/admin/store/${seg(id)}/hide`, Ok, {}),
      restore: (id: string) => request("POST", `/admin/store/${seg(id)}/restore`, Ok, {}),
      remove: (id: string, reason: string) =>
        request("POST", `/admin/store/${seg(id)}/remove`, Ok, { reason }),
      retakeThumb: (id: string) => request("POST", `/admin/store/${seg(id)}/thumb`, Ok, {}),
    },
    /** 사용 기록 보내기. 화면을 떠날 때는 keepalive 로 보내 끝까지 가게 합니다. */
    events: {
      send: (batch: EventBatch, opts: { keepalive?: boolean } = {}) =>
        request("POST", "/events", EventBatchResult, batch, opts),
    },
  };
}

export type OurkitClient = ReturnType<typeof createOurkitClient>;
/** 엔진이 쓰는 앱 데이터 표면(storage / collection). 멤버·링크 참여자·미리보기가 같은 모양입니다. */
export type AppDataApi = ReturnType<OurkitClient["apps"]["data"]>;
