import { z } from "zod";

/**
 * 알림(4-3, 설계 stage4 3장). FCM 하나로 Android·iOS 에 보냅니다.
 * 받는 사람은 공간 멤버뿐이고(링크 참여자는 없음), 알림 문구에 기록 내용은 넣지 않습니다.
 */
export const PushPlatform = z.enum(["android", "ios"]);
export type PushPlatform = z.infer<typeof PushPlatform>;

/** 같은 앱의 새 기록 알림은 사람마다 이 간격에 한 번 */
export const PUSH_RECORD_INTERVAL_MS = 10 * 60 * 1000;
/** 한 사람이 알림을 받는 기기 수(넘으면 오래 안 쓴 기기부터 지움) */
export const PUSH_DEVICES_PER_USER = 5;

/** FCM 등록 토큰(보이는 ASCII, 길이 넉넉히) */
const pushToken = z
  .string()
  .min(20)
  .max(4096)
  .regex(/^[\x21-\x7e]+$/);

export const RegisterPushDeviceInput = z
  .object({ token: pushToken, platform: PushPlatform })
  .strict();
export type RegisterPushDeviceInput = z.infer<typeof RegisterPushDeviceInput>;

export const UnregisterPushDeviceInput = z.object({ token: pushToken }).strict();
export type UnregisterPushDeviceInput = z.infer<typeof UnregisterPushDeviceInput>;

/** 공간·앱 알림 설정 */
export const PushSetting = z.object({ muted: z.boolean() }).strict();
export type PushSetting = z.infer<typeof PushSetting>;
