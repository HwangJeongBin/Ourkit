import { OurkitApiError } from "@ourkit/client";
import {
  type HtmlSecrets,
  PHOTO_SPACE_MAX,
  type PhotoInfo,
  normalizeAnswer,
  secretOpenAt,
} from "@ourkit/schema";
import { createMemoryDataApi } from "../memory-data";
import type { BridgeApi } from "./bridge";

/**
 * 올리기 전 미리보기용 연결 다리 저장소. 서버와 같은 모양이지만 메모리에만 두고, 화면을 닫으면 사라집니다.
 * 비밀 정답·잠긴 내용은 붙여 넣은 HTML 에서 뗀 비밀로 흉내 냅니다(만든 사람 본인 화면이라 괜찮음).
 */
export function createPreviewApi(opts: {
  me: string;
  secrets: HtmlSecrets | null;
  now?: () => Date;
}): BridgeApi {
  const now = opts.now ?? (() => new Date());
  let answers = opts.secrets?.answers ?? {};
  let locked = opts.secrets?.locked ?? {};
  const solved = new Set<string>();
  let local: Record<string, string> = {};
  const scores = new Map<string, { best: number; lower: boolean }>();
  const draws = new Map<string, string[]>();
  const photos = new Map<string, PhotoInfo & { bytes: Uint8Array }>();
  const notFound = () => new OurkitApiError(404, "not_found", "찾을 수 없습니다.");

  const html: BridgeApi["html"] = {
    local: {
      get: async () => ({ items: local }),
      set: async (items) => {
        local = { ...items };
        return { items: local };
      },
    },
    members: async () => ({ members: [{ name: opts.me, isMe: true }] }),
    // 미리보기 사진은 이 화면 메모리에만 둡니다(올리면 사라짐).
    photos: {
      list: async () => ({ photos: [...photos.values()].map(({ bytes: _, ...p }) => p) }),
      upload: async (bytes, type) => {
        if (photos.size >= PHOTO_SPACE_MAX) {
          throw new OurkitApiError(409, "quota_exceeded", "사진을 더 올릴 수 없어요.");
        }
        const id = crypto.randomUUID();
        photos.set(id, {
          id,
          type,
          size: bytes.length,
          author: { name: opts.me, isMe: true },
          canRemove: true,
          createdAt: now().toISOString(),
          bytes,
        });
        return { id };
      },
      get: async (id) => {
        const p = photos.get(id);
        if (!p) throw notFound();
        return { bytes: p.bytes, type: p.type };
      },
      remove: async (id) => {
        if (!photos.delete(id)) throw notFound();
        return { ok: true as const };
      },
    },
    scores: (name) => ({
      submit: async (input) => {
        const lower = input.lowerIsBetter ?? false;
        const cur = scores.get(name);
        const better = !cur || (lower ? input.score < cur.best : input.score > cur.best);
        if (better) scores.set(name, { best: input.score, lower });
        return { best: scores.get(name)?.best ?? input.score, improved: better };
      },
      top: async () => {
        const cur = scores.get(name);
        return {
          scores: cur ? [{ rank: 1, name: opts.me, score: cur.best, isMe: true }] : [],
        };
      },
    }),
    secret: (key) => ({
      check: async (answer) => {
        const want = Object.hasOwn(answers, key) ? (answers[key] ?? []) : [];
        const correct = want.some((a) => normalizeAnswer(a) === normalizeAnswer(answer));
        if (correct) solved.add(key);
        return { correct };
      },
    }),
    locked: (key) => ({
      open: async () => {
        // 서버(services/secrets.ts openLocked)와 같은 규칙
        const item = Object.hasOwn(locked, key) ? locked[key] : undefined;
        if (!item) throw notFound();
        const at = item.openAt ? secretOpenAt(item.openAt) : null;
        if ((at && now().getTime() >= at.getTime()) || (item.or && solved.has(item.or))) {
          return { open: true as const, content: item.content };
        }
        return {
          open: false as const,
          until: at ? at.toISOString() : null,
          needs: item.or ?? null,
        };
      },
    }),
    draws: (key) => ({
      // 미리보기에는 나 혼자라 챙길 사람이 없습니다.
      manitto: async () => ({ giveTo: null }),
      // 미리보기에는 나 혼자라 나눠 받을 카드가 없습니다.
      deal: async () => ({ card: null, total: 0 }),
      pick: async (input) => {
        const fixed = draws.get(key);
        if (fixed) return { result: fixed };
        const pool = [...input.candidates];
        for (let i = pool.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [pool[i], pool[j]] = [pool[j] as string, pool[i] as string];
        }
        const result = pool.slice(0, Math.min(input.count, pool.length));
        draws.set(key, result);
        return { result };
      },
      reset: async () => {
        draws.delete(key);
        return { ok: true as const };
      },
    }),
  };
  // 미리보기는 만든 사람 본인 화면이므로 앱 안 설정(비밀 읽기·저장)도 메모리로 흉내 냅니다.
  const manage: NonNullable<BridgeApi["manage"]> = {
    secrets: async () => ({ answers, locked }),
    saveSecrets: async (next) => {
      answers = next.answers;
      locked = next.locked;
    },
  };
  // 방: 미리보기에는 나 혼자라 신호를 받을 사람이 없습니다(보내기는 성공, 아무도 받지 않음).
  const room: NonNullable<BridgeApi["room"]> = { send: () => {} };
  return { data: createMemoryDataApi({ authorName: opts.me }), html, manage, room };
}
