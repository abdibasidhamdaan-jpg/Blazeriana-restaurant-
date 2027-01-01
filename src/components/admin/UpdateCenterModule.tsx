import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  DownloadCloud,
  FlaskConical,
  Info,
  Lock,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { AVAILABLE_APP_UPDATES } from '../../lib/aiBuilder';
import { AppUpdateEntry, DeploymentStatus } from '../../types/pos';

const STATUS_BADGE: Record<DeploymentStatus, string> = {
  Pending: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  Testing: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  Deploying: 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300',
  Published: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  Failed: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300',
};

export const UpdateCenterModule: React.FC = () => {
  const {
    state,
    currentStaff,
    connectedTerminalsCount,
    liveUpdateStatus,
    checkForLiveUpdates,
    applyPendingBuildUpdate,
    broadcastCacheRefreshAllDevices,
    restoreLastWorkingServerRelease,
    createManualBackup,
    rollbackAppVersion,
    publishAppUpdate,
    showToast,
  } = usePOS();
  const isAdmin = currentStaff?.role === 'admin';

  const [backupLabel, setBackupLabel] = useState('');
  const [stagedUpdate, setStagedUpdate] = useState<AppUpdateEntry | null>(null);
  const [busyAction, setBusyAction] = useState<'check' | 'cache' | 'rollback' | null>(null);

  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-8 text-center space-y-3">
        <Lock className="w-10 h-10 text-rose-500 mx-auto" />
        <h2 className="font-display font-bold text-lg text-rose-900 dark:text-rose-100">
          Admin Authorization Required
        </h2>
        <p className="text-xs text-rose-700 dark:text-rose-300 max-w-md mx-auto">
          System Update Center controls, backups, and rollbacks are restricted to Admin accounts.
        </p>
      </div>
    );
  }

  const handleCheck = async () => {
    setBusyAction('check');
    try {
      await checkForLiveUpdates();
      showToast('Checked for the latest approved version.', 'info');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRefreshAllCaches = async () => {
    setBusyAction('cache');
    try {
      const res = await broadcastCacheRefreshAllDevices();
      if (!res.ok) {
        showToast(res.error || 'Could not refresh terminal caches.', 'error');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreServerRelease = async () => {
    setBusyAction('rollback');
    try {
      const res = await restoreLastWorkingServerRelease('Manual restore from Admin Update Center');
      if (!res.ok) {
        showToast(res.error || 'Could not restore last working version.', 'error');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const latestRemoteVersion = liveUpdateStatus.remoteManifest?.releaseVersion || state.appVersion;
  const statusLabel =
    liveUpdateStatus.checkState === 'checking'
      ? 'Checking...'
      : liveUpdateStatus.checkState === 'update_available'
      ? 'Update Ready'
      : liveUpdateStatus.checkState === 'error'
      ? 'Check Failed'
      : 'Up to Date';
  const statusColor =
    liveUpdateStatus.checkState === 'update_available'
      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
      : liveUpdateStatus.checkState === 'error'
      ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
      : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap lg:flex-nowrap items-start justify-between gap-4">
        <div className="max-w-2xl min-w-0">
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <DownloadCloud className="w-6 h-6 text-blue-500 shrink-0" />
            <span>Live Update &amp; Deployment Center</span>
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Automatic background updates keep connected Android phones, tablets, and desktops on the latest approved release, clear outdated caches safely, and protect active sessions and all restaurant data.
          </p>
        </div>
        <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-4 py-2.5 text-xs shrink-0">
          <div className="text-[10px] uppercase font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
            <Radio className="w-3 h-3 text-emerald-500" />
            <span>{connectedTerminalsCount} Connected Terminal{connectedTerminalsCount === 1 ? '' : 's'}</span>
          </div>
          <div className="font-display font-extrabold text-xl text-blue-700 dark:text-blue-200 font-mono-num">
            v{state.appVersion}
          </div>
        </div>
      </div>

      {/* Live Build, Cache & Automatic Delivery Status */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-display font-bold text-sm">
            <Sparkles className="w-4 h-4 text-blue-500" />
            <span>Version, Cache &amp; Sync Control</span>
            <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${statusColor}`}>
              {statusLabel}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCheck()}
              disabled={busyAction !== null}
              className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'check' ? 'animate-spin' : ''}`} />
              <span>Check for Updates</span>
            </button>
            <button
              type="button"
              onClick={() => void handleRefreshAllCaches()}
              disabled={busyAction !== null}
              className="px-3 py-1.5 rounded-xl border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:brightness-95 font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Refresh All Device Caches</span>
            </button>
            <button
              type="button"
              onClick={() => void handleRestoreServerRelease()}
              disabled={busyAction !== null}
              className="px-3 py-1.5 rounded-xl border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restore Last Working</span>
            </button>
            {liveUpdateStatus.updateAvailable && (
              <button
                type="button"
                onClick={() => void applyPendingBuildUpdate(true)}
                className="btn-pos-gradient px-3.5 py-1.5 rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <DownloadCloud className="w-3.5 h-3.5" />
                <span>Apply New Build Now</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70">
            <div className="text-[10px] text-slate-500 uppercase">Current Version</div>
            <div className="font-bold font-mono-num text-sm">v{state.appVersion}</div>
            <div className="text-[10px] text-slate-400 font-mono-num truncate">{liveUpdateStatus.clientBuildId}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70">
            <div className="text-[10px] text-slate-500 uppercase">Latest Version</div>
            <div className="font-bold font-mono-num text-sm">v{latestRemoteVersion}</div>
            <div className="text-[10px] text-slate-400 font-mono-num truncate">
              {liveUpdateStatus.remoteManifest?.buildId || 'Syncing...'}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70">
            <div className="text-[10px] text-slate-500 uppercase">Service Worker</div>
            <div className="font-bold capitalize text-sm">{liveUpdateStatus.cacheHealth.swStatus}</div>
            <div className="text-[10px] text-slate-400">Auto-cleanup enabled</div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70">
            <div className="text-[10px] text-slate-500 uppercase">Browser Caches</div>
            <div className="font-bold font-mono-num text-sm">{liveUpdateStatus.cacheHealth.cacheCount}</div>
            <div className="text-[10px] text-slate-400">Sessions preserved</div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70">
            <div className="text-[10px] text-slate-500 uppercase">Last Checked</div>
            <div className="font-bold text-sm">
              {liveUpdateStatus.lastCheckedAt
                ? new Date(liveUpdateStatus.lastCheckedAt).toLocaleTimeString()
                : 'Just now'}
            </div>
            <div className="text-[10px] text-slate-400">Checks every 60s</div>
          </div>
        </div>

        {liveUpdateStatus.lastError && (
          <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/35 px-3 py-2 text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{liveUpdateStatus.lastError}</span>
          </div>
        )}

        <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/25 px-3.5 py-2.5 text-[11px] text-slate-700 dark:text-slate-300 flex items-start gap-2">
          <Info className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>How updates deliver:</strong> Changes to business rules, prices, tax, menus, tables, branding, themes, settings, and custom modules push instantaneously to every connected device with zero refresh or republish. Full source-code / UI-bundle changes automatically roll out to every browser and clear stale caches as soon as a new build is deployed to your host URL (manual Publish here, or automated via GitHub CI/CD to Cloud Run / your host).
          </p>
        </div>
      </div>

      {/* Active Live Business Rules Summary */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-display font-bold text-sm flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-500" />
            <span>Active Live Business &amp; Payment Rules</span>
          </div>
          <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
            Synced automatically to POS, Cashier &amp; Payment Modal
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70">
            <div className="text-[10px] text-slate-500 uppercase">Tax Mode</div>
            <div className="font-bold font-mono-num capitalize">
              {state.settings.taxRate}% {state.businessRules.taxCalculationMode}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70">
            <div className="text-[10px] text-slate-500 uppercase">Rounding Step</div>
            <div className="font-bold font-mono-num">${state.businessRules.roundingStep.toFixed(2)}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70">
            <div className="text-[10px] text-slate-500 uppercase">Service Charge</div>
            <div className="font-bold font-mono-num">
              {state.businessRules.serviceChargeRate}% ({state.businessRules.serviceChargeAppliesTo})
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70">
            <div className="text-[10px] text-slate-500 uppercase">Delivery Fee</div>
            <div className="font-bold font-mono-num">${state.businessRules.deliveryFee.toFixed(2)}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70">
            <div className="text-[10px] text-slate-500 uppercase">Cashier Disc Cap</div>
            <div className="font-bold font-mono-num">{state.businessRules.maxCashierDiscountPercent}%</div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70">
            <div className="text-[10px] text-slate-500 uppercase">Shift / Auto-Close</div>
            <div className="font-bold">
              {state.businessRules.cashierRequireShiftOpen ? 'Req.' : 'Opt.'} /{' '}
              {state.businessRules.autoClosePaidTables ? 'Auto' : 'Keep'}
            </div>
          </div>
        </div>
      </div>

      {/* Data Protection Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-3.5">
          <div className="text-slate-500">Orders Preserved</div>
          <div className="font-mono-num font-bold text-lg">{state.orders.length}</div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-3.5">
          <div className="text-slate-500">Customers &amp; Credit</div>
          <div className="font-mono-num font-bold text-lg">{state.customers.length}</div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-3.5">
          <div className="text-slate-500">Active Custom Modules</div>
          <div className="font-mono-num font-bold text-lg">{state.customModules.length}</div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-3.5">
          <div className="text-slate-500">Rollback Snapshots</div>
          <div className="font-mono-num font-bold text-lg">{state.appVersions.length}</div>
        </div>
      </div>

      {/* Staged Test Preview Banner */}
      {stagedUpdate && (
        <div className="rounded-2xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-display font-bold text-sm flex items-center gap-2 text-amber-900 dark:text-amber-100">
              <FlaskConical className="w-4 h-4" />
              <span>Staging Test Preview: v{stagedUpdate.version} — {stagedUpdate.title}</span>
            </div>
            <button
              type="button"
              onClick={() => setStagedUpdate(null)}
              className="text-amber-700 dark:text-amber-300 hover:underline font-semibold cursor-pointer"
            >
              Exit Test Preview
            </button>
          </div>
          <ul className="list-disc pl-5 space-y-1 text-amber-800 dark:text-amber-200">
            {stagedUpdate.highlights.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                publishAppUpdate(stagedUpdate);
                setStagedUpdate(null);
              }}
              className="btn-pos-gradient px-4 py-2 rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Backup &amp; Publish v{stagedUpdate.version}</span>
            </button>
          </div>
        </div>
      )}

      {/* Available Updates */}
      <div className="space-y-3">
        <h2 className="font-display font-bold text-lg">Available Updates</h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {AVAILABLE_APP_UPDATES.map((upd) => {
            const installed = state.appVersion === upd.version;
            return (
              <div
                key={upd.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-3 text-xs flex flex-col"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-display font-bold text-base">{upd.title}</div>
                    <div className="text-[11px] text-slate-500 font-mono-num">
                      v{upd.version} · Released {upd.releasedAt}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                      installed
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                    }`}
                  >
                    {installed ? 'Installed' : upd.kind}
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-300">{upd.summary}</p>
                <ul className="list-disc pl-5 space-y-1 text-slate-500 flex-1">
                  {upd.highlights.map((h) => (
                    <li key={h}>{h}</li>
                  ))}
                </ul>
                <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setStagedUpdate(upd)}
                    className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <FlaskConical className="w-3.5 h-3.5" /> Test Preview
                  </button>
                  <button
                    type="button"
                    disabled={installed}
                    onClick={() => publishAppUpdate(upd)}
                    className="btn-pos-gradient px-4 py-2 rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{installed ? 'Current Version' : 'Publish Update'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Manual Backup */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-3 text-xs">
        <div className="font-bold text-sm flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-500" />
          <span>Create Safety Backup Snapshot</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            value={backupLabel}
            onChange={(e) => setBackupLabel(e.target.value)}
            placeholder={`Backup label (e.g. Before weekend launch v${state.appVersion})`}
            className="flex-1 min-w-[240px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
          />
          <button
            type="button"
            onClick={() => {
              createManualBackup(backupLabel || `Manual Backup v${state.appVersion}`);
              setBackupLabel('');
            }}
            className="btn-pos-gradient px-4 py-2 rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" /> Create Backup
          </button>
        </div>
      </div>

      {/* Automated Deployment Pipeline History */}
      <div className="space-y-3">
        <h2 className="font-display font-bold text-lg">Live Deployment Pipeline History</h2>
        {state.deployments.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-6 text-center text-xs text-slate-500">
            No live deployments logged yet. Approve an AI Builder change or publish an update above to watch automated tests and live terminal sync.
          </div>
        ) : (
          <div className="space-y-2">
            {state.deployments.slice(0, 15).map((dep) => (
              <div
                key={dep.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-4 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold flex flex-wrap items-center gap-2">
                    <span>{dep.summary}</span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono-num text-[10px]">
                      v{dep.previousVersion} → v{dep.version}
                    </span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${STATUS_BADGE[dep.status]}`}>
                      {dep.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono-num">
                    {new Date(dep.completedAt || dep.startedAt).toLocaleString()} · {dep.triggeredBy}
                  </div>
                </div>
                {dep.errorMessage && (
                  <div className="text-rose-600 dark:text-rose-400 font-semibold">{dep.errorMessage}</div>
                )}
                {dep.testChecks.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {dep.testChecks.map((c) => (
                      <span
                        key={c.name}
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          c.passed
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                        }`}
                      >
                        {c.passed ? '✓' : '✕'} {c.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Version Backups & Rollback */}
      <div className="space-y-3">
        <h2 className="font-display font-bold text-lg">Version Backups &amp; Rollback</h2>
        {state.appVersions.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-8 text-center text-xs text-slate-500">
            No backups created yet. Click “Create Backup” above or publish an update to store a reversible snapshot.
          </div>
        ) : (
          <div className="space-y-2">
            {state.appVersions.map((snap) => (
              <div
                key={snap.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div>
                  <div className="font-bold flex items-center gap-2">
                    <span>{snap.label}</span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono-num text-[10px]">
                      v{snap.version}
                    </span>
                  </div>
                  <div className="text-slate-500 mt-0.5">{snap.summary}</div>
                  <div className="text-[11px] text-slate-400">
                    {new Date(snap.createdAt).toLocaleString()} · {snap.createdBy}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => rollbackAppVersion(snap.id)}
                  className="px-3.5 py-2 rounded-xl border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Rollback
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
