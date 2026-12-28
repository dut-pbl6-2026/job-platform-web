/**
 * Client-side preparation for avatar and company-logo uploads. The server accepts PNG, JPEG or WebP
 * up to 2 MB and detects the format from its signature; here the browser crops/scales the picked
 * image (square for avatars, contained for logos) and re-encodes it as WebP so any phone photo fits.
 */

export const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp";
const SUPPORTED = new Set(["image/png", "image/jpeg", "image/webp"]);
export const IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const IMAGE_MAX_KB = IMAGE_MAX_BYTES / 1024;

export function isSupportedImage(file: File): boolean {
  return SUPPORTED.has(file.type.toLowerCase());
}

async function prepareImage(file: File, mode: "cover" | "contain", max: number): Promise<File> {
  if (!isSupportedImage(file)) throw new Error("type");

  let prepared = file;
  try {
    const bitmap = await createImageBitmap(file);
    const { width, height } = bitmap;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (ctx) {
      let sx = 0;
      let sy = 0;
      let sw = width;
      let sh = height;
      if (mode === "cover") {
        const side = Math.min(width, height);
        sx = (width - side) / 2;
        sy = (height - side) / 2;
        sw = side;
        sh = side;
        const target = Math.max(1, Math.min(max, side));
        canvas.width = target;
        canvas.height = target;
      } else {
        const scale = Math.min(1, max / Math.max(width, height));
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
      }
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      bitmap.close?.();
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.92));
      if (blob && blob.size > 0) {
        prepared = new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "image"}.webp`, {
          type: blob.type || "image/webp",
        });
      }
    }
  } catch {
    // Undecodable by canvas: send the original file and let the server validate its signature.
  }

  if (prepared.size > IMAGE_MAX_BYTES) throw new Error("size");
  return prepared;
}

/** Square centre-cropped avatar, at most 512×512 WebP. */
export function prepareAvatarImage(file: File): Promise<File> {
  return prepareImage(file, "cover", 512);
}

/** Logo scaled to fit 512×512 without cropping (transparency kept). */
export function prepareLogoImage(file: File): Promise<File> {
  return prepareImage(file, "contain", 512);
}
