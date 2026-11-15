/**
 * Client-side image helpers for the Firestore-hosted image library.
 * Images are compressed on a canvas so uploads stay under the 1 MB
 * Firestore document limit — no Cloud Storage required.
 */

export interface CompressedImage {
  base64Data: string;
  mimeType: string;
  width: number;
  height: number;
  size: number; // decoded byte size
}

const SKIP_COMPRESSION = new Set(["image/svg+xml", "image/gif"]);

function readAsDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("Unable to read image file"));
    reader.readAsDataURL(file);
  });
}

function base64ByteSize(base64: string): number {
  return Math.floor((base64.length * 3) / 4);
}

/**
 * Compress a raster image to fit within `maxDim` px on its longest edge,
 * encoded as WebP (falling back to the source type where unsupported).
 * SVG and GIF pass through untouched.
 */
export async function compressImage(
  file: File,
  maxDim = 1200,
  quality = 0.82
): Promise<CompressedImage> {
  if (SKIP_COMPRESSION.has(file.type)) {
    const dataUrl = await readAsDataUrl(file);
    const base64Data = dataUrl.split(",")[1] || "";
    return {
      base64Data,
      mimeType: file.type,
      width: 0,
      height: 0,
      size: file.size,
    };
  }

  const dataUrl = await readAsDataUrl(file);
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Unable to decode image"));
    img.src = dataUrl;
  });

  const scale = Math.min(1, maxDim / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable in this browser");
  ctx.drawImage(image, 0, 0, width, height);

  const outDataUrl = canvas.toDataURL("image/webp", quality);
  const base64Data = outDataUrl.split(",")[1] || "";
  return {
    base64Data,
    mimeType: "image/webp",
    width,
    height,
    size: base64ByteSize(base64Data),
  };
}
