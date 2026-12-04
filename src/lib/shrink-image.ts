/**
 * Browser-only: shrinks a photo to at most `maxSide` px and re-encodes it as WebP, stepping the
 * quality down until it fits `maxBytes`. Phone photos are often 3–5 MB; this keeps uploads under
 * the 1 MB bucket limit without a server-side image library. Returns the original file if the
 * browser can't decode or encode it (the server still checks type and size).
 */
export async function shrinkImage(file: File, maxSide = 1024, maxBytes = 1024 * 1024): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    for (const quality of [0.85, 0.7, 0.55, 0.4]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
      if (blob?.type === "image/webp" && blob.size <= maxBytes) {
        return new File([blob], file.name.replace(/\.[^.]*$/, "") + ".webp", { type: "image/webp" });
      }
    }
  } catch {
    // Fall through: send the original and let the server explain.
  }
  return file;
}
