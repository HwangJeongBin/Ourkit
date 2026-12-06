import { OurkitApiError } from "@ourkit/client";
import { PHOTO_MAX_BYTES, PHOTO_MAX_SIDE } from "@ourkit/schema";

/** 휴대폰 원본 사진도 받아 줄이되, 너무 큰 파일은 열기 전에 거절합니다. */
const INPUT_MAX_BYTES = 30 * 1024 * 1024;

const cannotOpen = () =>
  new OurkitApiError(400, "bad_request", "사진을 열 수 없어요. 다른 사진으로 다시 골라 주세요.");

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

/**
 * 올리기 전 부모 화면에서 사진을 줄입니다(설계 11장).
 * - 긴 변 1600px JPEG 로 다시 그려 위치 같은 EXIF 정보를 떼고, 1MB 아래가 될 때까지 화질·크기를 낮춥니다.
 * - 방향(EXIF orientation)은 createImageBitmap 이 반영해서 그립니다.
 */
export async function shrinkPhoto(file: Blob): Promise<{ bytes: Uint8Array; type: string }> {
  if (file.size > INPUT_MAX_BYTES) {
    throw new OurkitApiError(413, "payload_too_large", "사진 파일이 너무 커요(30MB까지).");
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw cannotOpen();
  }
  try {
    let side = PHOTO_MAX_SIDE;
    for (let round = 0; round < 4; round++) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw cannotOpen();
      // 투명한 PNG 는 JPEG 로 바꾸면 검게 되므로 흰 바탕을 먼저 칠합니다.
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const q of [0.85, 0.7, 0.55]) {
        const blob = await toBlob(canvas, q);
        if (!blob) throw cannotOpen();
        if (blob.size <= PHOTO_MAX_BYTES) {
          return { bytes: new Uint8Array(await blob.arrayBuffer()), type: "image/jpeg" };
        }
      }
      side = Math.round(side * 0.75);
    }
    throw new OurkitApiError(413, "payload_too_large", "사진을 1MB 아래로 줄이지 못했어요.");
  } finally {
    bitmap.close();
  }
}
