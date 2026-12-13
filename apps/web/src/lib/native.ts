/**
 * 앱(Capacitor, 4-2) 전용 기능이 들어오는 자리.
 * 웹 빌드에서는 IS_APP 이 false 로 바뀌어 앱 코드(../native/capacitor)가 번들에서 빠지고,
 * 앱 빌드(vite build --mode app)에서는 main.tsx 가 그 코드를 불러와 installNative 로 채웁니다.
 */
export const IS_APP = import.meta.env.VITE_TARGET === "app";

export interface Native {
  /** 기기의 안전한 저장소(Android Keystore·iOS Keychain) */
  secure: {
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<void>;
    remove(key: string): Promise<void>;
  };
  /** 휴대폰 공유 시트. 사용자가 그냥 닫아도 true, 열지 못하면 false */
  share(url: string, title: string): Promise<boolean>;
  /**
   * 기기 클립보드. 앱 웹뷰는 navigator.clipboard.readText 를 권한 거부로 막아서(붙여 넣기 버튼이 안 됨)
   * 앱에서는 기기 클립보드를 직접 씁니다. read 는 비었으면 "".
   */
  clipboard: {
    read(): Promise<string>;
    write(text: string): Promise<void>;
  };
  /** 시스템 브라우저(Android Custom Tabs·iOS SFSafariViewController)로 열기 */
  openBrowser(url: string): Promise<void>;
  /** 휴대폰 알림(4-3). Firebase 설정 없이 만든 앱이면 null */
  push: PushBridge | null;
}

export type PushPermission = "granted" | "denied" | "prompt";

export interface PushBridge {
  permission(): Promise<PushPermission>;
  /** 알림 권한을 묻고, 받으면 이 기기를 등록합니다. */
  enable(): Promise<PushPermission>;
}

let impl: Native | null = null;
export const installNative = (n: Native) => {
  impl = n;
};
export const native = () => impl;
