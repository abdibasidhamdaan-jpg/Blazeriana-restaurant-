export interface BuildManifest {
  buildId: string;
  version: string;
  builtAt: string;
  mode: 'production' | 'development';
  releaseVersion?: string;
  releaseSummary?: string;
  lastCheckedAt?: string;
  cacheGeneration?: number;
}

export interface CacheHealthInfo {
  supported: boolean;
  cacheNames: string[];
  cacheCount: number;
  swStatus: 'active' | 'installing' | 'waiting' | 'none' | 'unsupported';
  swScope?: string;
}

export function getClientBuildInfo(): { buildId: string; builtAt: string; version: string } {
  const buildId =
    typeof __APP_BUILD_ID__ !== 'undefined' && __APP_BUILD_ID__ ? __APP_BUILD_ID__ : 'dev-live';
  const builtAt =
    typeof __APP_BUILD_TIME__ !== 'undefined' && __APP_BUILD_TIME__
      ? __APP_BUILD_TIME__
      : new Date().toISOString();
  const version =
    typeof __APP_BUILD_VERSION__ !== 'undefined' && __APP_BUILD_VERSION__
      ? __APP_BUILD_VERSION__
      : '2.4.0';
  return { buildId, builtAt, version };
}

/**
 * Determine whether a newer compiled build is available on the server.
 * Ignores 'dev-live' placeholder so dev preview never enters a reload loop.
 */
export function isNewerBuildAvailable(currentBuildId: string, remoteBuildId: string | undefined | null): boolean {
  if (!remoteBuildId || !currentBuildId) return false;
  if (currentBuildId === 'dev-live' || remoteBuildId === 'dev-live') return false;
  return currentBuildId.trim() !== remoteBuildId.trim();
}

/**
 * Determine whether it is safe to auto-reload the app shell without interrupting active POS operations.
 */
export function canSafelyAutoRefresh(isCheckoutActive: boolean, isOffline: boolean): boolean {
  if (isCheckoutActive) return false;
  if (isOffline) return false;
  return true;
}

export async function inspectCacheAndSWHealth(): Promise<CacheHealthInfo> {
  if (typeof window === 'undefined') {
    return { supported: false, cacheNames: [], cacheCount: 0, swStatus: 'unsupported' };
  }
  const cacheNames: string[] = [];
  if ('caches' in window) {
    try {
      const keys = await window.caches.keys();
      cacheNames.push(...keys);
    } catch {
      // Ignore cache access errors in restricted iframes
    }
  }

  let swStatus: CacheHealthInfo['swStatus'] = 'unsupported';
  let swScope: string | undefined;
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg) {
        swStatus = 'none';
      } else if (reg.waiting) {
        swStatus = 'waiting';
        swScope = reg.scope;
      } else if (reg.installing) {
        swStatus = 'installing';
        swScope = reg.scope;
      } else if (reg.active) {
        swStatus = 'active';
        swScope = reg.scope;
      } else {
        swStatus = 'none';
      }
    } catch {
      swStatus = 'none';
    }
  }

  return {
    supported: 'caches' in window || 'serviceWorker' in navigator,
    cacheNames,
    cacheCount: cacheNames.length,
    swStatus,
    swScope,
  };
}

/**
 * Purge outdated browser caches (excluding font caches unless forced) and ask the
 * active Service Worker to check for updates immediately.
 * NEVER touches localStorage or sessionStorage so user sessions and offline orders remain intact.
 */
export async function purgeOutdatedAppCaches(options?: { forceAll?: boolean }): Promise<number> {
  if (typeof window === 'undefined') return 0;
  let removed = 0;
  if ('caches' in window) {
    try {
      const keys = await window.caches.keys();
      for (const key of keys) {
        const isFontCache = key.includes('google-fonts') || key.includes('gstatic-fonts');
        if (options?.forceAll || !isFontCache) {
          const ok = await window.caches.delete(key);
          if (ok) removed += 1;
        }
      }
    } catch {
      // Ignore cache errors
    }
  }
  if ('serviceWorker' in navigator) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update().catch(() => undefined)));
    } catch {
      // Ignore SW update errors
    }
  }
  return removed;
}

export async function fetchRemoteBuildManifest(): Promise<BuildManifest | null> {
  try {
    const resp = await fetch(`/api/live-update/manifest?t=${Date.now()}`, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { ok?: boolean; manifest?: BuildManifest };
    if (!data?.manifest?.buildId) return null;
    return { ...data.manifest, lastCheckedAt: new Date().toISOString() };
  } catch {
    return null;
  }
}

export function isCheckoutModalOpen(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(window.__POS_ACTIVE_CHECKOUT__);
}

const LAST_APPLIED_BUILD_KEY = 'pos_last_applied_build_id';
const LAST_RELOAD_ATTEMPT_KEY = 'pos_last_build_reload_at';

/**
 * Guard against accidental infinite reload loops if a reverse proxy briefly serves an old HTML shell.
 */
export function shouldAttemptShellReload(targetBuildId: string, nowMs = Date.now()): boolean {
  if (typeof sessionStorage === 'undefined') return false;
  try {
    const lastTarget = sessionStorage.getItem(LAST_APPLIED_BUILD_KEY);
    const lastAt = Number(sessionStorage.getItem(LAST_RELOAD_ATTEMPT_KEY) || '0');
    if (lastTarget === targetBuildId && nowMs - lastAt < 30_000) {
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

export function markShellReloadAttempt(targetBuildId: string, nowMs = Date.now()): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(LAST_APPLIED_BUILD_KEY, targetBuildId);
    sessionStorage.setItem(LAST_RELOAD_ATTEMPT_KEY, String(nowMs));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Safely apply a new compiled build shell: clears outdated asset caches, asks SW to activate,
 * and reloads cleanly WITHOUT touching localStorage/sessionStorage auth sessions or restaurant records.
 */
export async function applyBuildUpdateAndReload(targetBuildId: string, options?: { force?: boolean }): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (!options?.force && !shouldAttemptShellReload(targetBuildId)) {
    return false;
  }
  markShellReloadAttempt(targetBuildId);
  await purgeOutdatedAppCaches({ forceAll: false });
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
    } catch {
      // Ignore
    }
  }
  window.location.reload();
  return true;
}
