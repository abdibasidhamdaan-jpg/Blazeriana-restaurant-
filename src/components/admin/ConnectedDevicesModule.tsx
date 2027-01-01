import React, { useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Database,
  HardDrive,
  Image as ImageIcon,
  Laptop,
  Monitor,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tablet,
  Trash2,
  Upload,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import type { ConnectedDeviceRecord } from '../../lib/deviceRegistry';
import { formatBytes } from '../../lib/mediaStorage';

function platformIcon(platform: string) {
  const lower = platform.toLowerCase();
  if (lower.includes('phone') || lower.includes('iphone')) return Smartphone;
  if (lower.includes('tablet') || lower.includes('ipad')) return Tablet;
  if (lower.includes('mac') || lower.includes('laptop')) return Laptop;
  return Monitor;
}

export const ConnectedDevicesModule: React.FC = () => {
  const {
    state,
    currentStaff,
    connectedDevicesList,
    connectedDevicesCount,
    currentDeviceId,
    sharedWorkspaceId,
    sharedRevision,
    realtimeStatus,
    lastSyncedAt,
    logoMeta,
    refreshDevices,
    setDeviceBlocked,
    uploadPermanentLogo,
    removePermanentLogo,
    updateLogoStorageLimit,
    showToast,
  } = usePOS();
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [logoUploading, setLogoUploading] = useState(false);
  const [logoProgress, setLogoProgress] = useState(0);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [failedFile, setFailedFile] = useState<File | null>(null);
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);
  const [removingLogo, setRemovingLogo] = useState(false);

  const [limitDraft, setLimitDraft] = useState(String(logoMeta.maxLogoSizeMb || 25));
  const [savingLimit, setSavingLimit] = useState(false);

  const isAdmin = currentStaff?.role === 'admin';

  useEffect(() => {
    refreshDevices();
  }, [refreshDevices]);

  useEffect(() => {
    setLimitDraft(String(logoMeta.maxLogoSizeMb || 25));
  }, [logoMeta.maxLogoSizeMb]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshDevices();
    } finally {
      setRefreshing(false);
    }
  };

  const handleToggleBlock = async (dev: ConnectedDeviceRecord) => {
    if (dev.deviceId === currentDeviceId && !dev.revoked) return;
    setBusyId(dev.deviceId);
    try {
      await setDeviceBlocked(dev.deviceId, !dev.revoked);
    } finally {
      setBusyId(null);
    }
  };

  const performLogoUpload = async (file: File) => {
    setLogoError(null);
    setFailedFile(null);
    setLogoUploading(true);
    setLogoProgress(5);
    try {
      const res = await uploadPermanentLogo(file, (pct) => setLogoProgress(pct));
      if (!res.ok) {
        setLogoError(res.error || 'Logo upload failed. Please retry.');
        setFailedFile(file);
      }
    } finally {
      setLogoUploading(false);
    }
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isAdmin) {
      showToast('Only Admin can manage the permanent logo.', 'error');
      e.target.value = '';
      return;
    }
    await performLogoUpload(file);
    e.target.value = '';
  };

  const handleConfirmRemoveLogo = async () => {
    setRemovingLogo(true);
    try {
      const res = await removePermanentLogo();
      if (res.ok) setConfirmRemoveOpen(false);
    } finally {
      setRemovingLogo(false);
    }
  };

  const handleSaveLimit = async () => {
    const numeric = Number(limitDraft);
    if (!Number.isFinite(numeric) || numeric < 1 || numeric > 100) {
      showToast('Upload limit must be between 1 MB and 100 MB.', 'error');
      return;
    }
    setSavingLimit(true);
    try {
      await updateLogoStorageLimit(numeric);
    } finally {
      setSavingLimit(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-rose-200 dark:border-rose-900/50 bg-rose-50/70 dark:bg-rose-950/30 p-8 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-rose-500 mx-auto" />
        <h2 className="font-display font-bold text-lg">Admin Access Required</h2>
        <p className="text-sm text-slate-500">
          Only authorized administrators can manage connected devices, permanent logo storage, and sync controls.
        </p>
      </div>
    );
  }

  const onlineCount = connectedDevicesList.filter((d) => d.online && !d.revoked).length;
  const blockedCount = connectedDevicesList.filter((d) => d.revoked).length;
  const activeLogoUrl = logoMeta.logoUrl || state.settings.logoDataUrl || '';
  const statusLabel =
    realtimeStatus === 'online'
      ? 'Online'
      : realtimeStatus === 'syncing'
      ? 'Synchronizing'
      : 'Offline';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold flex items-center gap-2.5">
            <Wifi className="w-6 h-6 text-emerald-500" />
            <span>Connected Devices, Sync &amp; Logo Storage</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Real-time multi-device sync health, active staff terminals, and permanent server-backed restaurant logo storage
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] hover:border-blue-500/60 text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 text-blue-500 ${refreshing ? 'animate-spin' : ''}`} />
          <span>Refresh Devices</span>
        </button>
      </div>

      {/* Sync Health KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-1">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5 text-blue-500" />
            <span>Live Sync Status</span>
          </div>
          <div
            className={`font-display text-xl font-bold flex items-center gap-2 ${
              realtimeStatus === 'online'
                ? 'text-emerald-600 dark:text-emerald-400'
                : realtimeStatus === 'syncing'
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {realtimeStatus === 'syncing' ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  realtimeStatus === 'online' ? 'bg-emerald-500' : 'bg-rose-500'
                }`}
              />
            )}
            <span>{statusLabel}</span>
          </div>
          <div className="text-[11px] text-slate-400 font-mono-num truncate">
            {lastSyncedAt
              ? `Last sync ${new Date(lastSyncedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}`
              : `/workspaces/${sharedWorkspaceId}`}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-1">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <Wifi className="w-3.5 h-3.5 text-emerald-500" />
            <span>Online Right Now</span>
          </div>
          <div className="font-mono-num text-2xl font-bold text-emerald-600 dark:text-emerald-400">
            {Math.max(onlineCount, connectedDevicesCount)}
          </div>
          <div className="text-[11px] text-slate-400">Active real-time streams</div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-1">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-violet-500" />
            <span>Known Devices</span>
          </div>
          <div className="font-mono-num text-2xl font-bold">{connectedDevicesList.length}</div>
          <div className="text-[11px] text-slate-400">{blockedCount} blocked</div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-1">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-indigo-500" />
            <span>Sync Revision</span>
          </div>
          <div className="font-mono-num text-2xl font-bold text-indigo-600 dark:text-indigo-400">
            #{sharedRevision}
          </div>
          <div className="text-[11px] text-slate-400">Atomic server merge</div>
        </div>
      </div>

      {/* Permanent Restaurant Logo & Storage Controls */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="space-y-1">
            <h2 className="font-display font-bold text-base flex items-center gap-2">
              <ImageIcon className="w-4.5 h-4.5 text-blue-500" />
              <span>Permanent Restaurant Logo</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Stored permanently on the server outside browser memory. Survives refresh, logout, reinstall, device switches, and restarts.
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
              activeLogoUrl
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : 'bg-slate-200/70 dark:bg-slate-800 text-slate-500'
            }`}
          >
            {activeLogoUrl ? 'Saved Permanently' : 'No Logo Uploaded'}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
          {/* Preview + Actions */}
          <div className="lg:col-span-2 flex flex-wrap items-start gap-4">
            <div className="w-24 h-24 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 flex items-center justify-center p-2 shrink-0 overflow-hidden">
              {activeLogoUrl ? (
                <img
                  src={activeLogoUrl}
                  alt="Restaurant Logo"
                  className="max-w-full max-h-full object-contain"
                />
              ) : (
                <ImageIcon className="w-8 h-8 text-slate-300 dark:text-slate-600" />
              )}
            </div>

            <div className="flex-1 min-w-[220px] space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <label
                  className={`btn-pos-gradient px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer ${
                    logoUploading ? 'opacity-60 pointer-events-none' : ''
                  }`}
                >
                  {logoUploading ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4" />
                  )}
                  <span>{activeLogoUrl ? 'Replace Logo' : 'Upload Logo'}</span>
                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,.svg,image/jpeg,image/png,image/webp,image/svg+xml"
                    onChange={handleLogoFileChange}
                    disabled={logoUploading}
                    className="hidden"
                  />
                </label>

                {activeLogoUrl && (
                  <button
                    type="button"
                    onClick={() => setConfirmRemoveOpen(true)}
                    className="px-3.5 py-2.5 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-300 hover:bg-rose-100 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove Logo</span>
                  </button>
                )}
              </div>

              <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
                <div>Supported formats: PNG, JPG, JPEG, WEBP, SVG (sanitized)</div>
                {activeLogoUrl && (
                  <>
                    <div className="font-mono-num truncate">
                      Path: <span className="text-slate-700 dark:text-slate-200">{activeLogoUrl}</span>
                    </div>
                    <div>
                      {logoMeta.originalName || logoMeta.fileName || 'Saved logo'}
                      {logoMeta.mimeType ? ` · ${logoMeta.mimeType}` : ''}
                      {logoMeta.sizeBytes > 0 ? ` · ${formatBytes(logoMeta.sizeBytes)}` : ''}
                    </div>
                    {logoMeta.updatedAt && (
                      <div className="font-mono-num">
                        Updated {new Date(logoMeta.updatedAt).toLocaleString()}
                        {logoMeta.updatedBy ? ` by ${logoMeta.updatedBy}` : ''}
                      </div>
                    )}
                  </>
                )}
              </div>

              {logoUploading && (
                <div className="space-y-1 max-w-sm">
                  <div className="flex justify-between text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                    <span>Uploading to permanent storage...</span>
                    <span className="font-mono-num">{logoProgress}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-blue-600 transition-all duration-200"
                      style={{ width: `${logoProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {logoError && (
                <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 flex items-center justify-between gap-2 text-xs text-rose-700 dark:text-rose-300">
                  <span>{logoError}</span>
                  {failedFile && (
                    <button
                      type="button"
                      onClick={() => void performLogoUpload(failedFile)}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer shrink-0"
                    >
                      Retry
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Storage Limit Setting */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
              <HardDrive className="w-4 h-4 text-indigo-500" />
              <span>Logo Upload Size Limit</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Configure the maximum allowed logo file size (1–100 MB) for high-resolution brand assets.
            </p>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={100}
                value={limitDraft}
                onChange={(e) => setLimitDraft(e.target.value)}
                className="w-24 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111C35] text-sm font-mono-num"
              />
              <span className="text-xs font-semibold text-slate-500">MB</span>
              <button
                type="button"
                onClick={() => void handleSaveLimit()}
                disabled={savingLimit}
                className="ml-auto px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {savingLimit ? 'Saving...' : 'Save Limit'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Devices List */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <h2 className="font-display font-bold text-base">Active &amp; Known Devices</h2>
          <span className="text-[11px] text-slate-500">
            Block a lost or unauthorized device immediately without deleting restaurant data
          </span>
        </div>

        {connectedDevicesList.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500 space-y-2">
            <WifiOff className="w-7 h-7 text-slate-400 mx-auto" />
            <p>Waiting for devices to connect to the live hub...</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {connectedDevicesList.map((dev) => {
              const Icon = platformIcon(dev.platform);
              const isSelf = dev.deviceId === currentDeviceId;
              return (
                <div
                  key={dev.deviceId}
                  className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-900/40 transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border ${
                        dev.revoked
                          ? 'bg-rose-500/10 border-rose-400/30 text-rose-500'
                          : dev.online
                          ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-600 dark:text-emerald-400'
                          : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-400'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-bold text-sm flex items-center gap-2 flex-wrap">
                        <span>{dev.name}</span>
                        {isSelf && (
                          <span className="px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-600 dark:text-blue-400 text-[10px] font-bold uppercase">
                            This Device
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            dev.revoked
                              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                              : dev.online
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : 'bg-slate-200/70 dark:bg-slate-800 text-slate-500'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              dev.revoked ? 'bg-rose-500' : dev.online ? 'bg-emerald-500' : 'bg-slate-400'
                            }`}
                          />
                          {dev.revoked ? 'Blocked' : dev.online ? 'Online' : 'Offline'}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>
                          User:{' '}
                          <strong className="text-slate-700 dark:text-slate-200">
                            {dev.staffName ? `${dev.staffName} (${dev.staffRole})` : 'Not signed in'}
                          </strong>
                        </span>
                        <span>·</span>
                        <span className="font-mono-num">
                          Last seen{' '}
                          {new Date(dev.lastSeenAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono-num text-slate-400 truncate">
                        ID: {dev.deviceId}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busyId === dev.deviceId || (isSelf && !dev.revoked)}
                    onClick={() => handleToggleBlock(dev)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border transition-colors shrink-0 ${
                      isSelf && !dev.revoked
                        ? 'border-slate-200 dark:border-slate-700 text-slate-400 cursor-not-allowed'
                        : dev.revoked
                        ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer'
                        : 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-300 hover:bg-rose-100 cursor-pointer'
                    }`}
                  >
                    {dev.revoked ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Restore Access</span>
                      </>
                    ) : (
                      <>
                        <Ban className="w-3.5 h-3.5" />
                        <span>{isSelf ? 'Active Admin' : 'Block Device'}</span>
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Explicit Confirmation Modal for Logo Removal */}
      {confirmRemoveOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] p-6 space-y-4 shadow-2xl">
            <h4 className="font-display font-bold text-base">Remove Permanent Logo?</h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              This will delete the restaurant logo from permanent server storage and remove it from every connected device and receipt immediately.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmRemoveOpen(false)}
                disabled={removingLogo}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmRemoveLogo()}
                disabled={removingLogo}
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {removingLogo ? 'Removing...' : 'Confirm Remove'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
