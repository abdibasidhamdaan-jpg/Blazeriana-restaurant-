import React, { useEffect, useRef, useState } from 'react';
import { Crop, RotateCw, Save, Sliders, X } from 'lucide-react';
import {
  formatBytes,
  ImageTransformOptions,
  loadImageElement,
  optimizeImageSource,
  OptimizedImageResult,
} from '../../lib/mediaStorage';

interface ImageEditorModalProps {
  open: boolean;
  title: string;
  sourceDataUrl: string;
  mimeType: string;
  originalSize: number;
  onClose: () => void;
  onSave: (result: OptimizedImageResult) => Promise<void> | void;
}

type AspectPreset = 'free' | '1:1' | '4:3' | '16:9';

export const ImageEditorModal: React.FC<ImageEditorModalProps> = ({
  open,
  title,
  sourceDataUrl,
  mimeType,
  originalSize,
  onClose,
  onSave,
}) => {
  const isSvg = mimeType === 'image/svg+xml';
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [imgSize, setImgSize] = useState<{ w: number; h: number }>({ w: 1, h: 1 });
  const [aspect, setAspect] = useState<AspectPreset>('free');
  const [cropX, setCropX] = useState(0);
  const [cropY, setCropY] = useState(0);
  const [cropW, setCropW] = useState(1);
  const [cropH, setCropH] = useState(1);
  const [rotationDeg, setRotationDeg] = useState<0 | 90 | 180 | 270>(0);
  const [maxDimension, setMaxDimension] = useState<number>(2400);
  const [quality, setQuality] = useState<number>(0.88);
  const [outputFormat, setOutputFormat] = useState<'image/webp' | 'image/jpeg' | 'image/png'>('image/webp');
  const [estimatedBytes, setEstimatedBytes] = useState<number>(originalSize);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const loadedImgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!open || !sourceDataUrl) return;
    setError('');
    setAspect('free');
    setCropX(0);
    setCropY(0);
    setCropW(1);
    setCropH(1);
    setRotationDeg(0);
    setMaxDimension(2400);
    setQuality(0.88);
    setEstimatedBytes(originalSize);
    if (isSvg) return;

    let cancelled = false;
    loadImageElement(sourceDataUrl)
      .then((img) => {
        if (cancelled) return;
        loadedImgRef.current = img;
        setImgSize({ w: img.naturalWidth || img.width || 1, h: img.naturalHeight || img.height || 1 });
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load image preview.');
      });
    return () => {
      cancelled = true;
    };
  }, [open, sourceDataUrl, isSvg, originalSize]);

  // Apply aspect ratio preset cleanly
  const applyPreset = (preset: AspectPreset) => {
    setAspect(preset);
    if (preset === 'free' || isSvg) {
      setCropX(0);
      setCropY(0);
      setCropW(1);
      setCropH(1);
      return;
    }
    const targetRatio = preset === '1:1' ? 1 : preset === '4:3' ? 4 / 3 : 16 / 9;
    const srcRatio = imgSize.w / imgSize.h;
    if (srcRatio > targetRatio) {
      const nextW = targetRatio / srcRatio;
      setCropW(Number(nextW.toFixed(3)));
      setCropH(1);
      setCropX(Number(((1 - nextW) / 2).toFixed(3)));
      setCropY(0);
    } else {
      const nextH = srcRatio / targetRatio;
      setCropW(1);
      setCropH(Number(nextH.toFixed(3)));
      setCropX(0);
      setCropY(Number(((1 - nextH) / 2).toFixed(3)));
    }
  };

  // Render live cropped & rotated preview onto canvas
  useEffect(() => {
    if (!open || isSvg || !canvasRef.current || !loadedImgRef.current) return;
    const img = loadedImgRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const sx = Math.round(imgSize.w * cropX);
    const sy = Math.round(imgSize.h * cropY);
    const sw = Math.max(1, Math.round(imgSize.w * Math.min(cropW, 1 - cropX)));
    const sh = Math.max(1, Math.round(imgSize.h * Math.min(cropH, 1 - cropY)));
    const swapped = rotationDeg === 90 || rotationDeg === 270;
    const baseW = swapped ? sh : sw;
    const baseH = swapped ? sw : sh;
    const previewScale = Math.min(1, 560 / Math.max(baseW, baseH));
    canvas.width = Math.max(1, Math.round(baseW * previewScale));
    canvas.height = Math.max(1, Math.round(baseH * previewScale));

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotationDeg * Math.PI) / 180);
    const drawW = swapped ? canvas.height : canvas.width;
    const drawH = swapped ? canvas.width : canvas.height;
    ctx.drawImage(img, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }, [open, isSvg, imgSize, cropX, cropY, cropW, cropH, rotationDeg]);

  // Estimate output byte size when controls settle
  useEffect(() => {
    if (!open || isSvg || !loadedImgRef.current) return;
    const timer = setTimeout(() => {
      const opts: ImageTransformOptions = {
        cropX,
        cropY,
        cropW: Math.min(cropW, 1 - cropX),
        cropH: Math.min(cropH, 1 - cropY),
        maxWidth: maxDimension,
        maxHeight: maxDimension,
        rotationDeg,
        quality,
        outputFormat,
      };
      optimizeImageSource(sourceDataUrl, mimeType, opts)
        .then((res) => setEstimatedBytes(res.optimizedSize))
        .catch(() => {});
    }, 220);
    return () => clearTimeout(timer);
  }, [open, isSvg, sourceDataUrl, mimeType, cropX, cropY, cropW, cropH, maxDimension, rotationDeg, quality, outputFormat]);

  if (!open) return null;

  const handleSave = async () => {
    setSaving(true);
    setError('');
    try {
      const opts: ImageTransformOptions = {
        cropX,
        cropY,
        cropW: Math.min(cropW, 1 - cropX),
        cropH: Math.min(cropH, 1 - cropY),
        maxWidth: maxDimension,
        maxHeight: maxDimension,
        rotationDeg,
        quality,
        outputFormat,
      };
      const result = await optimizeImageSource(sourceDataUrl, mimeType, opts);
      await onSave(result);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save image.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Edit image ${title}`}
    >
      <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="font-display font-bold text-lg flex items-center gap-2">
              <Crop className="w-5 h-5 text-blue-500" />
              <span>Preview, Crop &amp; Optimize</span>
            </h2>
            <p className="text-xs text-slate-500 truncate max-w-md">{title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close image editor"
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Preview Canvas */}
          <div className="lg:col-span-7 flex flex-col items-center justify-center rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 min-h-[280px]">
            {isSvg ? (
              <img src={sourceDataUrl} alt={title} className="max-h-72 max-w-full object-contain" />
            ) : (
              <canvas
                ref={canvasRef}
                data-testid="image-editor-canvas"
                className="max-h-80 max-w-full rounded-lg shadow-sm bg-white"
              />
            )}
            <div className="mt-3 flex flex-wrap items-center justify-center gap-4 text-[11px] text-slate-500 font-mono-num">
              <span>Original: {formatBytes(originalSize)}</span>
              <span>Estimated: {formatBytes(estimatedBytes)}</span>
              {!isSvg && (
                <span>
                  Source: {imgSize.w}×{imgSize.h}px
                </span>
              )}
            </div>
          </div>

          {/* Controls */}
          <div className="lg:col-span-5 space-y-4 text-xs">
            {isSvg ? (
              <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 p-4 text-emerald-800 dark:text-emerald-200">
                Vector SVG image detected. Scripts and unsafe attributes have been sanitized automatically. SVG graphics scale infinitely on menus, screens, and thermal receipts.
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <div className="font-semibold flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                    <Crop className="w-3.5 h-3.5" /> Crop Aspect Ratio
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {(['free', '1:1', '4:3', '16:9'] as AspectPreset[]).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => applyPreset(p)}
                        className={`px-2 py-2 rounded-lg font-semibold border cursor-pointer capitalize ${
                          aspect === p
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="text-slate-500">Crop X ({Math.round(cropX * 100)}%)</span>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, 0.9 - (cropW - 0.1))}
                      step={0.01}
                      value={cropX}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setCropX(v);
                        if (v + cropW > 1) setCropW(Number(Math.max(0.1, 1 - v).toFixed(3)));
                      }}
                      className="w-full"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-500">Crop Y ({Math.round(cropY * 100)}%)</span>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, 0.9 - (cropH - 0.1))}
                      step={0.01}
                      value={cropY}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setCropY(v);
                        if (v + cropH > 1) setCropH(Number(Math.max(0.1, 1 - v).toFixed(3)));
                      }}
                      className="w-full"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-500">Width ({Math.round(cropW * 100)}%)</span>
                    <input
                      type="range"
                      min={0.15}
                      max={Number((1 - cropX).toFixed(3))}
                      step={0.01}
                      value={Math.min(cropW, 1 - cropX)}
                      onChange={(e) => setCropW(Number(e.target.value))}
                      className="w-full"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-500">Height ({Math.round(cropH * 100)}%)</span>
                    <input
                      type="range"
                      min={0.15}
                      max={Number((1 - cropY).toFixed(3))}
                      step={0.01}
                      value={Math.min(cropH, 1 - cropY)}
                      onChange={(e) => setCropH(Number(e.target.value))}
                      className="w-full"
                    />
                  </label>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setRotationDeg((prev) => (((prev + 90) % 360) as 0 | 90 | 180 | 270))}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" /> Rotate 90° ({rotationDeg}°)
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('free')}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                  >
                    Reset Crop
                  </button>
                </div>

                <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
                  <div className="font-semibold flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                    <Sliders className="w-3.5 h-3.5" /> Resize &amp; Optimization
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="space-y-1">
                      <span className="text-slate-500">Max Dimension</span>
                      <select
                        value={maxDimension}
                        onChange={(e) => setMaxDimension(Number(e.target.value))}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                      >
                        <option value={4000}>High-Res (4000px)</option>
                        <option value={2400}>Ultra (2400px)</option>
                        <option value={1920}>Full HD (1920px)</option>
                        <option value={1280}>Web (1280px)</option>
                        <option value={800}>Menu Card (800px)</option>
                        <option value={512}>Logo (512px)</option>
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-500">Format</span>
                      <select
                        value={outputFormat}
                        onChange={(e) => setOutputFormat(e.target.value as 'image/webp' | 'image/jpeg' | 'image/png')}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                      >
                        <option value="image/webp">WEBP (Best quality/size)</option>
                        <option value="image/jpeg">JPEG (Photos)</option>
                        <option value="image/png">PNG (Lossless / alpha)</option>
                      </select>
                    </label>
                  </div>
                  {outputFormat !== 'image/png' && (
                    <label className="block space-y-1">
                      <span className="text-slate-500">Quality ({Math.round(quality * 100)}%)</span>
                      <input
                        type="range"
                        min={0.4}
                        max={1}
                        step={0.02}
                        value={quality}
                        onChange={(e) => setQuality(Number(e.target.value))}
                        className="w-full"
                      />
                    </label>
                  )}
                </div>
              </>
            )}

            {error && (
              <div className="rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 px-3 py-2 text-rose-700 dark:text-rose-200">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="btn-pos-gradient px-4 py-2 rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Saving...' : 'Save Optimized'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
