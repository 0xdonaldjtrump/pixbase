/* Photo pipeline: load -> crop -> adjust -> compress until it fits on-chain.
   Re-encoding through a canvas also strips EXIF metadata (GPS location, camera serial). */

export type Adjust = { brightness: number; contrast: number; saturation: number; warmth: number; bw: boolean };
export const NO_ADJUST: Adjust = { brightness: 0, contrast: 0, saturation: 0, warmth: 0, bw: false };
export type Crop = "square" | "original" | "portrait";
export type Encoded = { bytes: Uint8Array; mime: 0 | 1; url: string; width: number; height: number; quality: number };

export const SIZES = [
  { key: "s", label: "Small", bytes: 16_000, side: 640 },
  { key: "m", label: "Medium", bytes: 30_000, side: 900 },
  { key: "l", label: "Large", bytes: 47_000, side: 1200 },
] as const;

export async function loadImage(file: File): Promise<ImageBitmap> {
  if (!file.type.startsWith("image/")) throw new Error("That file is not an image.");
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return await createImageBitmap(img);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

/** Draws the cropped + adjusted photo on a canvas no larger than maxSide. */
export function render(src: ImageBitmap, crop: Crop, adj: Adjust, maxSide: number, zoom = 1): HTMLCanvasElement {
  let sw = src.width, sh = src.height;
  const ratio = crop === "square" ? 1 : crop === "portrait" ? 4 / 5 : sw / sh;
  if (sw / sh > ratio) sw = sh * ratio; else sh = sw / ratio;
  sw /= zoom; sh /= zoom;
  const sx = (src.width - sw) / 2, sy = (src.height - sh) / 2;
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(sw * scale));
  c.height = Math.max(1, Math.round(sh * scale));
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
  applyAdjust(ctx, c.width, c.height, adj);
  return c;
}

function applyAdjust(ctx: CanvasRenderingContext2D, w: number, h: number, a: Adjust) {
  if (!a.brightness && !a.contrast && !a.saturation && !a.warmth && !a.bw) return;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const b = a.brightness * 2.55;
  const cf = (259 * (a.contrast * 2.55 + 255)) / (255 * (259 - a.contrast * 2.55));
  const s = 1 + a.saturation / 100;
  const wr = a.warmth * 0.6, wb = -a.warmth * 0.6;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], g = d[i + 1], bl = d[i + 2];
    r = cf * (r - 128) + 128 + b; g = cf * (g - 128) + 128 + b; bl = cf * (bl - 128) + 128 + b;
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    if (a.bw) { r = g = bl = l; } else { r = l + (r - l) * s; g = l + (g - l) * s; bl = l + (bl - l) * s; }
    d[i] = r + wr; d[i + 1] = g; d[i + 2] = bl + wb; // Uint8ClampedArray clamps
  }
  ctx.putImageData(img, 0, 0);
}

const toBlob = (c: HTMLCanvasElement, type: string, q: number) =>
  new Promise<Blob | null>((res) => c.toBlob(res, type, q));

let webpOk: boolean | undefined;
async function canWebp() {
  if (webpOk === undefined) {
    const c = document.createElement("canvas");
    c.width = c.height = 2;
    const b = await toBlob(c, "image/webp", 0.8);
    webpOk = !!b && b.type === "image/webp";
  }
  return webpOk;
}

/** Finds the best quality (and if needed a smaller size) that fits into maxBytes. */
export async function encode(canvas: HTMLCanvasElement, maxBytes: number): Promise<Encoded> {
  const webp = await canWebp();
  const type = webp ? "image/webp" : "image/jpeg";
  let c = canvas;
  for (let attempt = 0; attempt < 8; attempt++) {
    let lo = 0.3, hi = 0.95, best: Blob | null = null, bestQ = 0;
    for (let i = 0; i < 7; i++) {
      const q = (lo + hi) / 2;
      const b = await toBlob(c, type, q);
      if (b && b.size <= maxBytes) { best = b; bestQ = q; lo = q; } else hi = q;
    }
    if (!best) {
      const b = await toBlob(c, type, 0.3);
      if (b && b.size <= maxBytes) { best = b; bestQ = 0.3; }
    }
    if (best) {
      const bytes = new Uint8Array(await best.arrayBuffer());
      return { bytes, mime: webp ? 1 : 0, url: URL.createObjectURL(best), width: c.width, height: c.height, quality: bestQ };
    }
    const s = document.createElement("canvas");
    s.width = Math.round(c.width * 0.82); s.height = Math.round(c.height * 0.82);
    const ctx = s.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(c, 0, 0, s.width, s.height);
    c = s;
  }
  throw new Error("Could not compress this photo enough.");
}

export const CHUNK = 24_575;
export function toChunks(bytes: Uint8Array): `0x${string}`[] {
  const out: `0x${string}`[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    let h = "0x";
    for (const b of bytes.subarray(i, i + CHUNK)) h += b.toString(16).padStart(2, "0");
    out.push(h as `0x${string}`);
  }
  return out;
}

export function hexToBlobUrl(hex: string, mime: string): string {
  const raw = hex.startsWith("0x") ? hex.slice(2) : hex;
  const u = new Uint8Array(raw.length / 2);
  for (let i = 0; i < u.length; i++) u[i] = parseInt(raw.substr(i * 2, 2), 16);
  return URL.createObjectURL(new Blob([u], { type: mime }));
}
