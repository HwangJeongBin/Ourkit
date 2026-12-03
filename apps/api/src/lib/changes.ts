/**
 * 앱 데이터 변경 알림의 자리.
 * 지금 클라이언트는 포커스할 때와 열려 있는 동안 10초마다 다시 불러옵니다(재조회).
 * 나중에 실시간이 필요하면 앱마다 Durable Object 하나(이름 = appId)를 두고,
 * publish 가 그 객체로 알림을 보내 WebSocket 으로 연결된 화면에 "바뀌었으니 다시 불러와" 를 전합니다.
 * 알림에는 데이터 내용을 넣지 않습니다. 받는 쪽은 평소처럼 권한 검사를 거치는 API 로 다시 읽습니다.
 */
export interface AppChange {
  appId: string;
  spaceId: string;
  /** 바뀐 저장소 */
  target: "records" | "kv";
  /** records 면 컬렉션 이름, kv 면 키 */
  name: string;
  at: Date;
}

export interface ChangeFeed {
  publish(change: AppChange): void;
}

export const noopChangeFeed: ChangeFeed = { publish() {} };
