import type { ChatImage } from "./counsel";

const ALLOWED = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
const MAX_EDGE = 1280;
const MAX_FILES = 4;
const JPEG_QUALITY = 0.76;

export function imageSrc(img: ChatImage) {
  return `data:${img.mediaType};base64,${img.data}`;
}

function blobToData(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("이미지를 읽지 못했습니다."));
    reader.onload = () => {
      const result = String(reader.result);
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(blob);
  });
}

export async function filesToImages(files: File[]): Promise<ChatImage[]> {
  if (files.length > MAX_FILES) {
    throw new Error(`이미지는 한 번에 ${MAX_FILES}장까지.`);
  }

  const out: ChatImage[] = [];
  for (const file of files) {
    if (!ALLOWED.has(file.type)) {
      throw new Error("jpeg, png, gif, webp만 첨부할 수 있어.");
    }
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("이미지를 처리하지 못했습니다.");
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY);
    });
    if (!blob) throw new Error("이미지를 압축하지 못했습니다.");
    out.push({ mediaType: "image/jpeg", data: await blobToData(blob) });
  }
  return out;
}
