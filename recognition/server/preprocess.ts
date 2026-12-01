// Spectral recognition server — image preprocessing. Authored by Claude (Anthropic), not by Kiro.
//
// What it does (all in memory; nothing is written to disk):
//   1. sniff the real format from magic bytes (never trust the client's MIME type)
//   2. decode with a pixel limit (decompression-bomb guard)
//   3. auto-orient from EXIF, then DROP ALL METADATA (EXIF/GPS/XMP/ICC) from the output
//   4. downscale so the long edge <= 2576 px by default: the API's high-resolution tier
//      (Claude 4.7 and later, incl. the default Opus 5.5) accepts up to 2576 px / 4784 visual
//      tokens; standard-tier models use 1568 px (set longEdge accordingly). Larger images are
//      downscaled by the API anyway, so sending more only costs bandwidth.
//   5. measure quality: blur (variance of Laplacian), brightness, contrast, illumination unevenness
//   6. only if shadows/low contrast are detected: flat-field correction (divide by a heavily
//      blurred background), then percentile auto-levels, output greyscale
// Whether step 6 improves recognition accuracy is UNMEASURED (needs real photos + live API).

import sharp from "sharp";
import type { Metadata, OutputInfo } from "sharp";

export type SniffedFormat = "jpeg" | "png" | "webp" | "gif" | "heif" | null;

export function sniff(buf: Uint8Array): SniffedFormat {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "png";
  const ascii = (a: number, b: number) => String.fromCharCode(...buf.slice(a, b));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (ascii(0, 3) === "GIF") return "gif";
  if (ascii(4, 8) === "ftyp" && /^(heic|heix|hevc|mif1|msf1|avif)$/.test(ascii(8, 12))) return "heif";
  return null;
}

export interface Quality {
  width: number; height: number; // after orientation, before resize
  blurScore: number; // variance of Laplacian on a 512-px greyscale copy; lower = blurrier
  brightness: number; // mean 0..255
  contrast: number; // paper (median) minus ink (darkest 1 %), 0..255 — suits line drawings, which are mostly paper
  unevenness: number; // (max - min) / mean of the large-scale background, 0..~2
  warnings: string[];
  enhanced: boolean;
}

export interface Prepared { base64: string; mediaType: "image/jpeg"; width: number; height: number; bytes: number; quality: Quality }

export class PreprocessError extends Error {
  constructor(public code: "UNSUPPORTED_FORMAT" | "DECODE_FAILED" | "TOO_MANY_PIXELS" | "TOO_SMALL", message: string) { super(message); }
}

export const THRESHOLDS = { blur: 60, dark: 70, lowContrast: 60, uneven: 0.35, minLongEdge: 400 };

export async function prepareImage(input: Uint8Array, opts: { longEdge?: number; maxInputPixels?: number; enhance?: "auto" | "off" | "always" } = {}): Promise<Prepared> {
  const fmt = sniff(input);
  if (!fmt) throw new PreprocessError("UNSUPPORTED_FORMAT", "That file isn't a JPEG, PNG, WebP, GIF or HEIF image.");
  const limitInputPixels = opts.maxInputPixels ?? 40_000_000;
  let meta: Metadata;
  try {
    meta = await sharp(input, { limitInputPixels, failOn: "error" }).metadata();
  } catch (e) {
    const m = String((e as Error).message);
    if (/pixel limit/i.test(m)) throw new PreprocessError("TOO_MANY_PIXELS", "The image has too many pixels.");
    if (fmt === "heif") throw new PreprocessError("UNSUPPORTED_FORMAT", "This HEIC/HEIF photo can't be decoded on the server. Set the camera to JPEG (\"Most compatible\") and retake.");
    throw new PreprocessError("DECODE_FAILED", "The image could not be decoded (corrupt or truncated file).");
  }
  if ((meta.width ?? 0) * (meta.height ?? 0) > limitInputPixels) throw new PreprocessError("TOO_MANY_PIXELS", "The image has too many pixels.");

  const longEdge = opts.longEdge ?? 2576;
  // decode + orient once; everything else derives from this
  let oriented: { data: Buffer; info: OutputInfo };
  try {
    oriented = await sharp(input, { limitInputPixels, failOn: "error" }).rotate()
      .resize({ width: longEdge, height: longEdge, fit: "inside", withoutEnlargement: true })
      .removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  } catch (e) {
    if (fmt === "heif") throw new PreprocessError("UNSUPPORTED_FORMAT", "This HEIC/HEIF photo can't be decoded on the server. Set the camera to JPEG and retake.");
    throw new PreprocessError("DECODE_FAILED", "The image could not be decoded.");
  }
  const { width: W, height: H, channels } = oriented.info;
  const origW = meta.autoOrient?.width ?? ([5, 6, 7, 8].includes(meta.orientation ?? 1) ? meta.height! : meta.width!);
  const origH = meta.autoOrient?.height ?? ([5, 6, 7, 8].includes(meta.orientation ?? 1) ? meta.width! : meta.height!);
  if (Math.max(origW, origH) < THRESHOLDS.minLongEdge) throw new PreprocessError("TOO_SMALL", `The image is only ${origW}×${origH} px. Use a photo at least ${THRESHOLDS.minLongEdge} px on the long side.`);

  const gray = toGray(oriented.data, W, H, channels);
  const q = measure(gray, W, H);
  const quality: Quality = { width: origW, height: origH, ...q, warnings: [], enhanced: false };
  if (q.blurScore < THRESHOLDS.blur) quality.warnings.push("The photo looks blurry. Hold the phone steady and tap to focus.");
  if (q.brightness < THRESHOLDS.dark) quality.warnings.push("The photo is dark. Use more light or the flash.");
  if (q.contrast < THRESHOLDS.lowContrast) quality.warnings.push("The drawing is faint. Darker pen lines read better.");
  if (q.unevenness > THRESHOLDS.uneven) quality.warnings.push("Uneven lighting or a shadow was detected; it was corrected automatically.");

  const enhance = opts.enhance ?? "auto";
  const doEnhance = enhance === "always" || (enhance === "auto" && (q.unevenness > THRESHOLDS.uneven || q.contrast < THRESHOLDS.lowContrast));
  let out: Buffer;
  if (doEnhance) {
    const flat = flatField(gray, W, H);
    out = await sharp(Buffer.from(flat), { raw: { width: W, height: H, channels: 1 } }).jpeg({ quality: 90, mozjpeg: true }).toBuffer();
    quality.enhanced = true;
  } else {
    out = await sharp(oriented.data, { raw: { width: W, height: H, channels } }).jpeg({ quality: 90, mozjpeg: true }).toBuffer();
  }
  // sharp writes no EXIF/XMP/ICC unless asked (withMetadata/keepMetadata), so GPS etc. are gone
  return { base64: out.toString("base64"), mediaType: "image/jpeg", width: W, height: H, bytes: out.length, quality };
}

// ---------------------------------------------------------------- pure image maths (exported for tests)

export function toGray(rgb: Uint8Array, W: number, H: number, ch: number): Uint8Array {
  const g = new Uint8Array(W * H);
  for (let i = 0, j = 0; i < W * H; i++, j += ch) g[i] = ch >= 3 ? (rgb[j] * 299 + rgb[j + 1] * 587 + rgb[j + 2] * 114) / 1000 : rgb[j];
  return g;
}

/** box blur with radius r (separable, two passes, O(N) per pass) */
export function boxBlur(src: Float32Array, W: number, H: number, r: number): Float32Array {
  const tmp = new Float32Array(W * H), out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    let acc = 0; const row = y * W;
    for (let x = -r; x <= r; x++) acc += src[row + Math.min(W - 1, Math.max(0, x))];
    for (let x = 0; x < W; x++) {
      tmp[row + x] = acc / (2 * r + 1);
      acc += src[row + Math.min(W - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < W; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(H - 1, Math.max(0, y)) * W + x];
    for (let y = 0; y < H; y++) {
      out[y * W + x] = acc / (2 * r + 1);
      acc += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x];
    }
  }
  return out;
}

function downsample(g: Uint8Array, W: number, H: number, target = 512) {
  const s = Math.max(1, Math.ceil(Math.max(W, H) / target));
  const w = Math.floor(W / s), h = Math.floor(H / s);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) acc += g[(y * s + dy) * W + x * s + dx];
    out[y * w + x] = acc / (s * s);
  }
  return { img: out, w, h };
}

export function measure(g: Uint8Array, W: number, H: number) {
  const { img, w, h } = downsample(g, W, H, 512);
  // Laplacian variance
  let sum = 0, sum2 = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const L = img[i - 1] + img[i + 1] + img[i - w] + img[i + w] - 4 * img[i];
    sum += L; sum2 += L * L; n++;
  }
  const blurScore = n ? sum2 / n - (sum / n) ** 2 : 0;
  const hist = new Uint32Array(256);
  let mean = 0;
  for (const v of img) { hist[Math.max(0, Math.min(255, Math.round(v)))]++; mean += v; }
  mean /= img.length;
  const pct = (p: number) => { let c = 0; const t = p * img.length; for (let i = 0; i < 256; i++) { c += hist[i]; if (c >= t) return i; } return 255; };
  // a sketch is >90 % paper, so p95-p5 would be ~0 even for a crisp drawing; compare paper to ink instead
  const contrast = pct(0.5) - pct(0.01);
  // large-scale background: blur at ~1/8 of the long edge, then compare its extremes
  const bg = boxBlur(boxBlur(img, w, h, Math.max(2, Math.round(Math.max(w, h) / 16))), w, h, Math.max(2, Math.round(Math.max(w, h) / 16)));
  let bmin = Infinity, bmax = -Infinity, bmean = 0;
  // ignore a margin where the blur sees the image edge
  const m = Math.round(Math.max(w, h) / 16);
  let bn = 0;
  for (let y = m; y < h - m; y++) for (let x = m; x < w - m; x++) { const v = bg[y * w + x]; bmin = Math.min(bmin, v); bmax = Math.max(bmax, v); bmean += v; bn++; }
  bmean = bn ? bmean / bn : mean;
  const unevenness = bn ? (bmax - bmin) / Math.max(1, bmean) : 0;
  return { blurScore: Math.round(blurScore * 10) / 10, brightness: Math.round(mean), contrast, unevenness: Math.round(unevenness * 1000) / 1000 };
}

/** Divide by the large-scale background (removes shadows/vignetting), then stretch 1st–99th percentile to 0..255. */
export function flatField(g: Uint8Array, W: number, H: number): Uint8Array {
  const f = Float32Array.from(g);
  const r = Math.max(4, Math.round(Math.max(W, H) / 24));
  const bg = boxBlur(boxBlur(f, W, H, r), W, H, r);
  const ratio = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) ratio[i] = f[i] / Math.max(8, bg[i]);
  const sorted = Float32Array.from(ratio).sort();
  const lo = sorted[Math.floor(0.01 * sorted.length)], hi = sorted[Math.floor(0.99 * sorted.length)];
  const out = new Uint8Array(W * H);
  const span = Math.max(1e-6, hi - lo);
  for (let i = 0; i < W * H; i++) out[i] = Math.max(0, Math.min(255, Math.round(((ratio[i] - lo) / span) * 255)));
  return out;
}
