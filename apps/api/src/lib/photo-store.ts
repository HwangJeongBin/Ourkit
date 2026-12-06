/**
 * 사진 바이트 저장소(설계 11장). 런타임마다 다르게 채웁니다.
 * - Cloudflare Workers: Workers KV 바인딩(무료로 시작, 나중에 R2 로 바꿀 때 이 구현만 갈아 끼움)
 * - Node(개발·테스트·e2e): 메모리. 서버를 다시 띄우면 사라집니다.
 * 키는 서비스가 photo/{spaceId}/{appId}/{photoId} 로 만들어 넘깁니다.
 */
export interface StoredPhoto {
  bytes: Uint8Array;
  type: string;
}

export interface PhotoStore {
  put(key: string, photo: StoredPhoto): Promise<void>;
  get(key: string): Promise<StoredPhoto | null>;
  delete(key: string): Promise<void>;
}

/** 저장소가 쓰기를 받지 않을 때(예: KV 하루 쓰기 한도). 서비스가 사람용 말로 바꿉니다. */
export class PhotoStoreFullError extends Error {}

export function createMemoryPhotoStore(): PhotoStore & { keys(): string[] } {
  const m = new Map<string, StoredPhoto>();
  return {
    async put(key, p) {
      m.set(key, { bytes: new Uint8Array(p.bytes), type: p.type });
    },
    async get(key) {
      return m.get(key) ?? null;
    },
    async delete(key) {
      m.delete(key);
    },
    keys: () => [...m.keys()],
  };
}
