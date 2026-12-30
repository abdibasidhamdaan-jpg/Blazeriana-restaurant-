import { MediaCategory } from '../types/pos';

export const MEDIA_DB_NAME = 'my_restaurant_pos_media_v1';
export const MEDIA_STORE_NAME = 'assets';
export const FIRESTORE_CHUNK_CHARS = 480_000;

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/svg+xml',
] as const;

export const ALLOWED_IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'svg'] as const;

export interface MediaValidationResult {
  ok: boolean;
  normalizedMime: string;
  error?: string;
}

export interface ImageTransformOptions {
  cropX?: number; // 0..1 relative to source width
  cropY?: number; // 0..1 relative to source height
  cropW?: number; // 0..1 relative to source width
  cropH?: number; // 0..1 relative to source height
  maxWidth?: number;
  maxHeight?: number;
  rotationDeg?: 0 | 90 | 180 | 270;
  quality?: number; // 0.3..1
  outputFormat?: 'image/webp' | 'image/jpeg' | 'image/png';
}

export interface OptimizedImageResult {
  dataUrl: string;
  thumbnailUrl: string;
  mimeType: string;
  width: number;
  height: number;
  optimizedSize: number;
}

export interface StorageUsageReport {
  usedBytes: number;
  quotaBytes: number | null;
  libraryBytes: number;
  assetCount: number;
  chunkCount: number;
  providerLabel: string;
}

// In-memory fallback so pure helpers and Node tests work cleanly without IndexedDB.
const memoryBlobMap = new Map<string, string>();

export function validateImageFileInfo(fileName: string, mimeType: string): MediaValidationResult {
  const lowerMime = (mimeType || '').trim().toLowerCase();
  const ext = (fileName.split('.').pop() || '').trim().toLowerCase();

  if (lowerMime === 'image/jpg' || lowerMime === 'image/jpeg' || (!lowerMime && (ext === 'jpg' || ext === 'jpeg'))) {
    return { ok: true, normalizedMime: 'image/jpeg' };
  }
  if (lowerMime === 'image/png' || (!lowerMime && ext === 'png')) {
    return { ok: true, normalizedMime: 'image/png' };
  }
  if (lowerMime === 'image/webp' || (!lowerMime && ext === 'webp')) {
    return { ok: true, normalizedMime: 'image/webp' };
  }
  if (lowerMime === 'image/svg+xml' || (!lowerMime && ext === 'svg')) {
    return { ok: true, normalizedMime: 'image/svg+xml' };
  }

  return {
    ok: false,
    normalizedMime: lowerMime,
    error: 'Unsupported image format. Please use JPG, JPEG, PNG, WEBP, or SVG.',
  };
}

/**
 * Strips potentially unsafe script tags, foreignObject blocks, inline event handlers,
 * and javascript:/data:text/html URLs from SVG markup before storing or displaying it.
 */
export function sanitizeSvg(rawSvg: string): string {
  let clean = rawSvg || '';
  clean = clean.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '');
  clean = clean.replace(/<script[\s\S]*?\/>/gi, '');
  clean = clean.replace(/<foreignObject[\s\S]*?>[\s\S]*?<\/foreignObject>/gi, '');
  clean = clean.replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '');
  clean = clean.replace(/<object[\s\S]*?>[\s\S]*?<\/object>/gi, '');
  clean = clean.replace(/<embed[\s\S]*?>/gi, '');
  clean = clean.replace(/\s+on[a-zA-Z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  clean = clean.replace(/(href|xlink:href)\s*=\s*("|')\s*(javascript:|data:text\/html)[\s\S]*?\2/gi, '$1=$2#$2');
  clean = clean.replace(/style\s*=\s*("|')[^"']*expression\s*\([^"']*\1/gi, '');
  return clean.trim();
}

export function svgTextToDataUrl(svgText: string): string {
  const sanitized = sanitizeSvg(svgText);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sanitized)}`;
}

export function estimateDataUrlBytes(dataUrl: string): number {
  if (!dataUrl) return 0;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const header = dataUrl.slice(0, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  if (header.includes(';base64')) {
    const padding = body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0;
    return Math.max(0, Math.floor((body.length * 3) / 4) - padding);
  }
  return new TextEncoder().encode(body).length;
}

export function chunkString(value: string, chunkSize = FIRESTORE_CHUNK_CHARS): string[] {
  const safeSize = Math.max(1024, Math.floor(chunkSize));
  if (!value) return [];
  const chunks: string[] = [];
  for (let i = 0; i < value.length; i += safeSize) {
    chunks.push(value.slice(i, i + safeSize));
  }
  return chunks;
}

export function reassembleChunks(chunks: Array<{ index: number; data: string }>): string {
  return [...chunks]
    .sort((a, b) => a.index - b.index)
    .map((c) => c.data)
    .join('');
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, exp);
  return `${value >= 10 || exp === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[exp]}`;
}

export function inferMediaCategory(fileName: string): MediaCategory {
  const lower = fileName.toLowerCase();
  if (lower.includes('logo')) return 'logo';
  if (lower.includes('banner') || lower.includes('hero')) return 'banner';
  if (lower.includes('drink') || lower.includes('coffee') || lower.includes('latte') || lower.includes('juice') || lower.includes('mojito')) {
    return 'drinks';
  }
  if (lower.includes('burger') || lower.includes('pizza') || lower.includes('pasta') || lower.includes('food') || lower.includes('grill')) {
    return 'food';
  }
  if (lower.includes('cat')) return 'category';
  return 'menu';
}

export function computeCropDimensions(
  srcW: number,
  srcH: number,
  options: ImageTransformOptions
): { sx: number; sy: number; sw: number; sh: number; outW: number; outH: number } {
  const cx = Math.min(1, Math.max(0, options.cropX ?? 0));
  const cy = Math.min(1, Math.max(0, options.cropY ?? 0));
  const cw = Math.min(1 - cx, Math.max(0.05, options.cropW ?? 1));
  const ch = Math.min(1 - cy, Math.max(0.05, options.cropH ?? 1));

  const sx = Math.round(srcW * cx);
  const sy = Math.round(srcH * cy);
  const sw = Math.max(1, Math.round(srcW * cw));
  const sh = Math.max(1, Math.round(srcH * ch));

  const rot = options.rotationDeg ?? 0;
  const swapped = rot === 90 || rot === 270;
  const baseOutW = swapped ? sh : sw;
  const baseOutH = swapped ? sw : sh;

  const maxW = options.maxWidth && options.maxWidth > 0 ? options.maxWidth : baseOutW;
  const maxH = options.maxHeight && options.maxHeight > 0 ? options.maxHeight : baseOutH;
  const scale = Math.min(1, maxW / baseOutW, maxH / baseOutH);

  return {
    sx,
    sy,
    sw,
    sh,
    outW: Math.max(1, Math.round(baseOutW * scale)),
    outH: Math.max(1, Math.round(baseOutH * scale)),
  };
}

// ---------- IndexedDB Local Full-Resolution Store ----------

function openMediaDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(MEDIA_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(MEDIA_STORE_NAME)) {
          db.createObjectStore(MEDIA_STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveMediaDataLocal(id: string, dataUrl: string): Promise<void> {
  memoryBlobMap.set(id, dataUrl);
  const db = await openMediaDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(MEDIA_STORE_NAME, 'readwrite');
      tx.objectStore(MEDIA_STORE_NAME).put({ id, dataUrl, updatedAt: Date.now() });
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function getMediaDataLocal(id: string): Promise<string | null> {
  const mem = memoryBlobMap.get(id);
  if (mem) return mem;
  const db = await openMediaDB();
  if (!db) return null;
  return new Promise<string | null>((resolve) => {
    try {
      const tx = db.transaction(MEDIA_STORE_NAME, 'readonly');
      const req = tx.objectStore(MEDIA_STORE_NAME).get(id);
      req.onsuccess = () => {
        db.close();
        const res = req.result as { dataUrl?: string } | undefined;
        if (res?.dataUrl) {
          memoryBlobMap.set(id, res.dataUrl);
          resolve(res.dataUrl);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function deleteMediaDataLocal(id: string): Promise<void> {
  memoryBlobMap.delete(id);
  const db = await openMediaDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(MEDIA_STORE_NAME, 'readwrite');
      tx.objectStore(MEDIA_STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function getStorageUsageReport(
  assets: Array<{ optimizedSize: number; chunkCount: number }>,
  cloudSyncActive: boolean
): Promise<StorageUsageReport> {
  const libraryBytes = assets.reduce((sum, a) => sum + (a.optimizedSize || 0), 0);
  const chunkCount = assets.reduce((sum, a) => sum + (a.chunkCount || 0), 0);
  let usedBytes = libraryBytes;
  let quotaBytes: number | null = null;

  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const estimate = await navigator.storage.estimate();
      if (typeof estimate.usage === 'number') usedBytes = Math.max(estimate.usage, libraryBytes);
      if (typeof estimate.quota === 'number' && estimate.quota > 0) quotaBytes = estimate.quota;
    } catch {
      // ignore quota estimation errors
    }
  }

  return {
    usedBytes,
    quotaBytes,
    libraryBytes,
    assetCount: assets.length,
    chunkCount,
    providerLabel: cloudSyncActive
      ? 'Chunked Firebase Firestore + Local IndexedDB'
      : 'Local IndexedDB (connect Cloud for multi-terminal chunk sync)',
  };
}

// ---------- Browser Canvas Image Optimization & Transform ----------

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Could not read file "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image data.'));
    img.src = src;
  });
}

function encodeCanvasToBudget(
  canvas: HTMLCanvasElement,
  mimeType: string,
  startQuality: number,
  maxBytes?: number
): string {
  let quality = startQuality;
  let out = canvas.toDataURL(mimeType, quality);
  if (!maxBytes || mimeType === 'image/png') return out;
  while (out.length > maxBytes && quality > 0.35) {
    quality = Math.max(0.35, quality - 0.12);
    out = canvas.toDataURL(mimeType, quality);
  }
  return out;
}

/**
 * Generates an optimized full-size image AND a compact receipt/menu thumbnail
 * compatible with Firestore's 120 KB root tenant logo limit.
 */
export async function optimizeImageSource(
  srcDataUrl: string,
  mimeType: string,
  options: ImageTransformOptions = {}
): Promise<OptimizedImageResult> {
  if (mimeType === 'image/svg+xml') {
    const safeUrl = srcDataUrl.startsWith('data:image/svg+xml')
      ? srcDataUrl
      : svgTextToDataUrl(srcDataUrl);
    const bytes = estimateDataUrlBytes(safeUrl);
    return {
      dataUrl: safeUrl,
      thumbnailUrl: safeUrl.length <= 105_000 ? safeUrl : safeUrl,
      mimeType: 'image/svg+xml',
      width: 512,
      height: 512,
      optimizedSize: bytes,
    };
  }

  const img = await loadImageElement(srcDataUrl);
  const srcW = img.naturalWidth || img.width || 1;
  const srcH = img.naturalHeight || img.height || 1;
  const { sx, sy, sw, sh, outW, outH } = computeCropDimensions(srcW, srcH, {
    ...options,
    maxWidth: options.maxWidth ?? 2400,
    maxHeight: options.maxHeight ?? 2400,
  });

  const rotation = options.rotationDeg ?? 0;
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context is unavailable in this browser.');

  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  if (rotation !== 0) {
    ctx.rotate((rotation * Math.PI) / 180);
  }
  const drawW = rotation === 90 || rotation === 270 ? outH : outW;
  const drawH = rotation === 90 || rotation === 270 ? outW : outH;
  ctx.drawImage(img, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  const targetMime =
    options.outputFormat ||
    (mimeType === 'image/png' ? 'image/webp' : mimeType === 'image/webp' ? 'image/webp' : 'image/jpeg');
  const quality = Math.min(1, Math.max(0.35, options.quality ?? 0.88));
  let dataUrl = encodeCanvasToBudget(canvas, targetMime, quality);
  let resolvedMime = dataUrl.startsWith('data:image/webp')
    ? 'image/webp'
    : dataUrl.startsWith('data:image/png')
    ? 'image/png'
    : 'image/jpeg';

  // Generate compact thumbnail (<= 360px, <= ~85 KB) for instant card & Firestore logo rendering
  const thumbScale = Math.min(1, 360 / Math.max(outW, outH));
  const thumbW = Math.max(1, Math.round(outW * thumbScale));
  const thumbH = Math.max(1, Math.round(outH * thumbScale));
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = thumbW;
  thumbCanvas.height = thumbH;
  const thumbCtx = thumbCanvas.getContext('2d');
  let thumbnailUrl = dataUrl;
  if (thumbCtx) {
    thumbCtx.drawImage(canvas, 0, 0, thumbW, thumbH);
    const preferredThumbMime = resolvedMime === 'image/png' ? 'image/webp' : resolvedMime;
    thumbnailUrl = encodeCanvasToBudget(thumbCanvas, preferredThumbMime, 0.8, 92_000);
    if (thumbnailUrl.length > 98_000) {
      thumbnailUrl = encodeCanvasToBudget(thumbCanvas, 'image/jpeg', 0.65, 92_000);
    }
  }

  return {
    dataUrl,
    thumbnailUrl,
    mimeType: resolvedMime,
    width: outW,
    height: outH,
    optimizedSize: estimateDataUrlBytes(dataUrl),
  };
}

/**
 * Convenience helper to process an uploaded File (JPG/JPEG/PNG/WEBP/SVG) with zero artificial MB cap.
 */
export async function processUploadedImageFile(
  file: File,
  options: ImageTransformOptions = {}
): Promise<OptimizedImageResult & { originalSize: number; category: MediaCategory; name: string }> {
  const validation = validateImageFileInfo(file.name, file.type);
  if (!validation.ok) {
    throw new Error(validation.error || 'Unsupported file format.');
  }

  if (validation.normalizedMime === 'image/svg+xml') {
    const rawText = await file.text();
    const safeUrl = svgTextToDataUrl(rawText);
    const bytes = estimateDataUrlBytes(safeUrl);
    return {
      dataUrl: safeUrl,
      thumbnailUrl: safeUrl,
      mimeType: 'image/svg+xml',
      width: 512,
      height: 512,
      optimizedSize: bytes,
      originalSize: file.size,
      category: inferMediaCategory(file.name),
      name: file.name,
    };
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const optimized = await optimizeImageSource(rawDataUrl, validation.normalizedMime, options);
  return {
    ...optimized,
    originalSize: file.size,
    category: inferMediaCategory(file.name),
    name: file.name,
  };
}
