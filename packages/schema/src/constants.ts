/** 그룹 공간 한 곳에 들어갈 수 있는 최대 인원. */
export const MAX_SPACE_MEMBERS = 10;

/** 초대 링크 유효 기간(일). */
export const INVITE_TTL_DAYS = 7;

/** 로그인 세션 유효 기간(일). */
export const SESSION_TTL_DAYS = 30;

export const SPACE_NAME_MAX = 30;
export const DISPLAY_NAME_MAX = 20;

/** 가입하면 자동으로 만들어지는 1인 공간의 이름. */
export const PERSONAL_SPACE_NAME = "내 공간";

/** 회원 탈퇴한 사람의 표시 이름(공간에 남은 기록의 작성자). */
export const DELETED_USER_NAME = "탈퇴한 사용자";

/** 웹 쿠키 이름. 앱은 같은 토큰을 Authorization: Bearer 로 보냅니다. */
export const SESSION_COOKIE = "ok_session";

// ── 앱·앱 데이터 ─────────────────────────────────────────
export const APP_TITLE_MAX = 40;
/** 앱 설정(config, private_config) 각각의 최대 크기(바이트, JSON 기준) */
export const APP_CONFIG_MAX_BYTES = 32 * 1024;
/** 기록 하나의 최대 크기(바이트, JSON 기준) */
export const RECORD_MAX_BYTES = 8 * 1024;
/** kv 값 하나의 최대 크기(바이트, JSON 기준) */
export const KV_VALUE_MAX_BYTES = 32 * 1024;
/** 앱 하나에 남아 있을 수 있는 기록 수 */
export const APP_RECORDS_MAX = 5000;
/** 한 사람(또는 앱 공용)이 가질 수 있는 kv 키 수 */
export const KV_KEYS_MAX = 100;
/** 기록 목록 한 번에 돌려주는 최대 개수 */
export const RECORDS_PAGE_MAX = 500;
export const NICKNAME_MAX = 20;
/** HTML 앱의 localStorage 대체품: 사람·앱마다 저장할 수 있는 크기(바이트, JSON 기준) */
export const LOCAL_STORAGE_MAX_BYTES = 256 * 1024;
/** 점수판 순위를 한 번에 돌려주는 최대 수 */
export const SCORES_TOP_MAX = 100;

/** 링크 참여자 쿠키 이름. 경로를 /v1/l/{token} 으로 묶어 링크마다 따로 저장됩니다. */
export const PARTICIPANT_COOKIE = "ok_participant";
/** 앱·WebView 처럼 쿠키를 못 쓰는 곳에서 참여자 토큰을 보내는 헤더. 참여 전에는 "new" */
export const PARTICIPANT_HEADER = "x-ourkit-participant";

// ── 사진(⑤, 설계 11장) ─────────────────────────────────
/** 사진 하나의 최대 크기(바이트). 휴대폰에서 줄여 올리므로 보통 200~400KB */
export const PHOTO_MAX_BYTES = 1024 * 1024;
/** 공간 하나에 둘 수 있는 사진 수(모든 앱 합계) */
export const PHOTO_SPACE_MAX = 200;
/** 올릴 수 있는 이미지 종류(서버가 첫 바이트로 다시 확인) */
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type PhotoType = (typeof PHOTO_TYPES)[number];
/** 휴대폰에서 줄일 때 긴 변의 최대 픽셀 */
export const PHOTO_MAX_SIDE = 1600;

/**
 * 지운 공간·앱·기록을 DB 에서 완전히 지우기까지의 기간(4-6, 개인정보처리방침과 같은 값).
 * 지우면 바로 화면에서 사라지고, 이 기간 동안은 이어 받기(삭제 표시)용으로만 남습니다.
 */
export const DELETED_RETENTION_DAYS = 30;

/** 스토어 심사용 계정의 표시 이름 */
export const REVIEW_DISPLAY_NAME = "스토어 심사";
