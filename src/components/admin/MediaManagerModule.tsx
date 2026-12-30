import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crop,
  HardDrive,
  Image as ImageIcon,
  Layers,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { MediaAsset, MediaCategory } from '../../types/pos';
import {
  formatBytes,
  getStorageUsageReport,
  OptimizedImageResult,
  processUploadedImageFile,
  StorageUsageReport,
} from '../../lib/mediaStorage';
import { ImageEditorModal } from './ImageEditorModal';

const MEDIA_CATEGORIES: { id: MediaCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'All Media' },
  { id: 'logo', label: 'Logo' },
  { id: 'menu', label: 'Menu' },
  { id: 'food', label: 'Food' },
  { id: 'drinks', label: 'Drinks' },
  { id: 'category', label: 'Categories' },
  { id: 'banner', label: 'Banners' },
  { id: 'other', label: 'Other' },
];

export const MediaManagerModule: React.FC = () => {
  const {
    state,
    currentStaff,
    cloudSyncActive,
    upsertMediaAsset,
    deleteMediaAsset,
    resolveMediaAssetUrl,
    applyLogoFromMedia,
    assignMediaToMenuItem,
    assignMediaToCategory,
    showToast,
  } = usePOS();
  const isAdmin = currentStaff?.role === 'admin' || currentStaff?.role === 'manager';

  const [filterCat, setFilterCat] = useState<MediaCategory | 'all'>('all');
  const [uploadCat, setUploadCat] = useState<MediaCategory>('menu');
  const [search, setSearch] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState<{ active: boolean; currentName: string; done: number; total: number; pct: number }>({
    active: false,
    currentName: '',
    done: 0,
    total: 0,
    pct: 0,
  });
  const [storageReport, setStorageReport] = useState<StorageUsageReport | null>(null);
  const [editing, setEditing] = useState<{
    asset: MediaAsset;
    sourceDataUrl: string;
  } | null>(null);
  const [replaceTargetId, setReplaceTargetId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    getStorageUsageReport(state.mediaAssets, cloudSyncActive)
      .then(setStorageReport)
      .catch(() => {});
  }, [state.mediaAssets, cloudSyncActive]);

  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.mediaAssets.filter((a) => {
      if (filterCat !== 'all' && a.category !== filterCat) return false;
      if (q && !a.name.toLowerCase().includes(q) && !a.category.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [state.mediaAssets, filterCat, search]);

  const handleFiles = async (fileList: FileList | File[], replaceAssetId?: string) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setUploading({ active: true, currentName: files[0].name, done: 0, total: files.length, pct: 0 });
    let successCount = 0;

    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      setUploading({
        active: true,
        currentName: file.name,
        done: i,
        total: files.length,
        pct: Math.round((i / files.length) * 100),
      });
      try {
        const processed = await processUploadedImageFile(file, {
          maxWidth: uploadCat === 'logo' ? 1024 : 2400,
          maxHeight: uploadCat === 'logo' ? 1024 : 2400,
          quality: 0.88,
        });
        const existing = replaceAssetId
          ? state.mediaAssets.find((a) => a.id === replaceAssetId)
          : undefined;
        const assetId = existing?.id || `med-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const now = new Date().toISOString();
        const asset: MediaAsset = {
          id: assetId,
          name: file.name,
          mimeType: processed.mimeType,
          category: existing?.category || (uploadCat === 'other' ? processed.category : uploadCat),
          originalSize: processed.originalSize,
          optimizedSize: processed.optimizedSize,
          width: processed.width,
          height: processed.height,
          chunkCount: 1,
          thumbnailUrl: processed.thumbnailUrl,
          uploadedBy: currentStaff?.name || 'Admin',
          createdAt: existing?.createdAt || now,
          updatedAt: now,
        };
        const res = await upsertMediaAsset(asset, processed.dataUrl, (filePct) => {
          const overall = Math.round(((i + filePct / 100) / files.length) * 100);
          setUploading({
            active: true,
            currentName: file.name,
            done: i,
            total: files.length,
            pct: overall,
          });
        });
        if (res.ok) successCount += 1;
      } catch (err) {
        showToast(err instanceof Error ? err.message : `Failed to upload ${file.name}`, 'error');
      }
    }

    setUploading({ active: false, currentName: '', done: 0, total: 0, pct: 0 });
    setReplaceTargetId(null);
    if (successCount > 0) {
      showToast(
        replaceAssetId
          ? 'Media asset replaced and optimized'
          : `Uploaded ${successCount} image${successCount === 1 ? '' : 's'}`,
        'success'
      );
    }
  };

  const openEditorForAsset = async (asset: MediaAsset) => {
    const fullUrl = (await resolveMediaAssetUrl(asset.id)) || asset.thumbnailUrl;
    setEditing({ asset, sourceDataUrl: fullUrl });
  };

  const handleSaveEdited = async (result: OptimizedImageResult) => {
    if (!editing) return;
    const updated: MediaAsset = {
      ...editing.asset,
      mimeType: result.mimeType,
      optimizedSize: result.optimizedSize,
      width: result.width,
      height: result.height,
      thumbnailUrl: result.thumbnailUrl,
      updatedAt: new Date().toISOString(),
    };
    const res = await upsertMediaAsset(updated, result.dataUrl);
    if (res.ok) {
      showToast(`Saved optimized "${updated.name}"`, 'success');
    }
  };

  const usagePct =
    storageReport && storageReport.quotaBytes
      ? Math.min(100, (storageReport.usedBytes / storageReport.quotaBytes) * 100)
      : 0;

  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-6 text-sm text-amber-900 dark:text-amber-200">
        Media Manager is restricted to Admin and Manager accounts.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap lg:flex-nowrap items-start justify-between gap-4">
        <div className="max-w-xl min-w-0">
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <ImageIcon className="w-6 h-6 text-blue-500 shrink-0" />
            <span>Advanced Media Manager</span>
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Upload, crop, resize, optimize, and assign high-resolution logos, menu items, drinks, and category photos across all terminals and receipts with no artificial app upload MB cap.
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] px-4 py-2.5 text-xs shrink-0 max-w-full sm:max-w-md">
          <div className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-emerald-500" />
            <span>{storageReport?.providerLabel || 'IndexedDB + Chunked Firestore'}</span>
          </div>
          <div className="text-slate-500 font-mono-num mt-0.5">
            Library: {formatBytes(storageReport?.libraryBytes || 0)} · {storageReport?.assetCount || 0} asset(s) · {storageReport?.chunkCount || 0} chunk(s)
            {storageReport?.quotaBytes ? ` · Device quota ${formatBytes(storageReport.quotaBytes)}` : ''}
          </div>
          {storageReport?.quotaBytes && (
            <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-blue-500 to-emerald-500 transition-all"
                style={{ width: `${Math.max(1, usagePct)}%` }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Multi-file Drop Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          if (e.dataTransfer.files?.length) {
            handleFiles(e.dataTransfer.files);
          }
        }}
        className={`rounded-2xl border-2 border-dashed p-6 transition-colors text-center space-y-4 ${
          dragActive
            ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/30'
            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111C35]'
        }`}
      >
        <div className="w-12 h-12 rounded-2xl btn-pos-gradient mx-auto flex items-center justify-center">
          <UploadCloud className="w-6 h-6 text-white" />
        </div>
        <div className="space-y-1">
          <div className="font-display font-bold text-sm">
            Drag &amp; drop one or multiple images (JPG, JPEG, PNG, WEBP, SVG)
          </div>
          <p className="text-xs text-slate-500">
            Automatic optimization preserves clarity while chunked cloud sync eliminates fixed app-side upload caps. Storage capacity follows your actual device/cloud quota.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 text-xs">
          <label className="inline-flex items-center gap-2">
            <span className="text-slate-500 font-medium">Upload Category:</span>
            <select
              value={uploadCat}
              onChange={(e) => setUploadCat(e.target.value as MediaCategory)}
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold"
            >
              {MEDIA_CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="btn-pos-gradient px-5 py-2.5 rounded-xl font-bold inline-flex items-center gap-2 cursor-pointer"
          >
            <UploadCloud className="w-4 h-4" />
            <span>Select Images</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".jpg,.jpeg,.png,.webp,.svg,image/jpeg,image/png,image/webp,image/svg+xml"
            multiple
            onChange={(e) => {
              if (e.target.files?.length) handleFiles(e.target.files);
              e.target.value = '';
            }}
            className="hidden"
          />
          <input
            ref={replaceInputRef}
            type="file"
            accept=".jpg,.jpeg,.png,.webp,.svg,image/jpeg,image/png,image/webp,image/svg+xml"
            onChange={(e) => {
              if (e.target.files?.length && replaceTargetId) {
                handleFiles(e.target.files, replaceTargetId);
              }
              e.target.value = '';
            }}
            className="hidden"
          />
        </div>

        {uploading.active && (
          <div className="max-w-md mx-auto text-left space-y-1.5 pt-2">
            <div className="flex justify-between text-[11px] font-medium text-slate-600 dark:text-slate-300">
              <span className="truncate">
                Optimizing &amp; uploading {uploading.currentName} ({uploading.done + 1}/{uploading.total})
              </span>
              <span className="font-mono-num">{uploading.pct}%</span>
            </div>
            <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-blue-600 to-violet-600 transition-all duration-150"
                style={{ width: `${uploading.pct}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Filters & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pos-scroll pb-1">
          {MEDIA_CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setFilterCat(c.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer border transition-colors ${
                filterCat === c.id
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] text-slate-600 dark:text-slate-300'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
        <div className="relative min-w-[220px] flex-1 max-w-xs">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search media library..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111C35] text-xs"
          />
        </div>
      </div>

      {/* Current Restaurant Logo Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {state.settings.logoDataUrl ? (
            <img
              src={state.settings.logoDataUrl}
              alt="Current Restaurant Logo"
              className="w-14 h-14 rounded-xl object-contain bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-1"
            />
          ) : (
            <div className="w-14 h-14 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-xs text-slate-400">
              No Logo
            </div>
          )}
          <div>
            <div className="font-bold text-sm">Active Restaurant Logo</div>
            <div className="text-xs text-slate-500">
              Displayed live across header, welcome screen, terminals, and printed thermal/PDF receipts.
            </div>
          </div>
        </div>
        <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
          <Sparkles className="w-3.5 h-3.5" />
          <span>Synced to all screens</span>
        </div>
      </div>

      {/* Library Grid */}
      {filteredAssets.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-10 text-center space-y-2">
          <Layers className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="font-bold text-sm">No media assets match this view</div>
          <p className="text-xs text-slate-500">
            Upload your restaurant logo, food dishes, drinks, or category banners above to build your reusable media library.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredAssets.map((asset) => (
            <div
              key={asset.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-hidden flex flex-col"
            >
              <div className="relative aspect-[4/3] bg-slate-100 dark:bg-slate-900 overflow-hidden">
                <img
                  src={asset.thumbnailUrl}
                  alt={asset.name}
                  className="w-full h-full object-cover"
                />
                <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-slate-900/75 text-white text-[10px] font-bold uppercase tracking-wide">
                  {asset.category}
                </span>
                <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-slate-900/75 text-white text-[10px] font-mono-num">
                  {asset.width}×{asset.height}
                </span>
              </div>
              <div className="p-3.5 space-y-2.5 flex-1 flex flex-col text-xs">
                <div>
                  <div className="font-bold truncate" title={asset.name}>
                    {asset.name}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono-num">
                    {formatBytes(asset.optimizedSize)}
                    {asset.originalSize > asset.optimizedSize
                      ? ` (from ${formatBytes(asset.originalSize)})`
                      : ''}
                    {' · '}
                    {asset.chunkCount} chunk{asset.chunkCount === 1 ? '' : 's'}
                  </div>
                </div>

                {/* Quick Assignment Selectors */}
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    defaultValue=""
                    aria-label={`Assign ${asset.name} to menu item`}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      assignMediaToMenuItem(asset, e.target.value);
                      e.target.value = '';
                    }}
                    className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-[11px]"
                  >
                    <option value="">To Menu...</option>
                    {state.menu.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                  <select
                    defaultValue=""
                    aria-label={`Assign ${asset.name} to category`}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      assignMediaToCategory(asset, e.target.value);
                      e.target.value = '';
                    }}
                    className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-[11px]"
                  >
                    <option value="">To Category...</option>
                    {state.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 mt-auto pt-1 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => applyLogoFromMedia(asset)}
                    className="flex-1 px-2 py-1.5 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 cursor-pointer"
                  >
                    Set Logo
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditorForAsset(asset)}
                    title="Preview, crop & resize"
                    aria-label={`Edit ${asset.name}`}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Crop className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReplaceTargetId(asset.id);
                      replaceInputRef.current?.click();
                    }}
                    title="Replace image"
                    aria-label={`Replace ${asset.name}`}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteMediaAsset(asset.id)}
                    title="Delete image"
                    aria-label={`Delete ${asset.name}`}
                    className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <ImageEditorModal
          open={Boolean(editing)}
          title={editing.asset.name}
          sourceDataUrl={editing.sourceDataUrl}
          mimeType={editing.asset.mimeType}
          originalSize={editing.asset.originalSize}
          onClose={() => setEditing(null)}
          onSave={handleSaveEdited}
        />
      )}
    </div>
  );
};
