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
  /** 시스템 브라우저(Android Custom Tabs·iOS SFSafariViewController)로 열기 */
  openBrowser(url: string): Promise<void>;
}

let impl: Native | null = null;
export const installNative = (n: Native) => {
  impl = n;
};
export const native = () => impl;
