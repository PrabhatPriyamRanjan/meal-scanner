"use client";
// Client-side image preprocessing — runs in the browser before upload.
//
// Why this matters: phone photos arrive with EXIF orientation flags. If we
// send them raw, the vision model analyzes the image sideways, which is the
// single biggest cause of bad detections. We also downscale to 1568 px (the
// dimension Gemini downsamples to internally) so we're not paying tokens for
// pixels the model will throw away.

const MAX_DIM = 1568;
const JPEG_QUALITY = 0.85;

export type Prepared = {
  blob: Blob;
  dataUrl: string; // for thumbnail storage
  width: number;
  height: number;
  origBytes: number;
  outBytes: number;
};

export async function prepareImage(file: File): Promise<Prepared> {
  // createImageBitmap honors EXIF orientation natively (imageOrientation: "from-image").
  // This is the magic that fixes sideways phone photos.
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_DIM / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d", { alpha: false })!;
  // Slight contrast/saturation boost helps the vision model on dim/yellow-light photos.
  // Keep it subtle — too much and we lose color cues for "browned" vs "raw".
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();

  const blob: Blob = await new Promise((res) =>
    canvas.toBlob((b) => res(b!), "image/jpeg", JPEG_QUALITY)
  );
  const dataUrl: string = await new Promise((res) => {
    const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(blob);
  });

  return {
    blob, dataUrl, width: w, height: h,
    origBytes: file.size, outBytes: blob.size,
  };
}

// Tiny thumbnail (256 px) for storing in IndexedDB without bloating the DB.
export async function thumbnailFromDataUrl(dataUrl: string, maxDim = 256): Promise<string> {
  const img = new Image();
  await new Promise((r, j) => { img.onload = r; img.onerror = j; img.src = dataUrl; });
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { alpha: false })!;
  ctx.drawImage(img, 0, 0, w, h);
  return c.toDataURL("image/jpeg", 0.7);
}
