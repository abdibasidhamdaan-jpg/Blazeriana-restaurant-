import React, { useState } from 'react';
import {
  Activity,
  Bell,
  ChefHat,
  Cloud,
  Coffee,
  CreditCard,
  LayoutGrid,
  LogOut,
  Moon,
  Printer,
  RefreshCw,
  Settings,
  ShoppingBag,
  Sun,
  UtensilsCrossed,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { signInWithGoogle, signOutFirebase } from '../../lib/firebase';
import { t } from '../../lib/i18n';
import { ScreenId } from '../../types/pos';

const NAV_ITEMS: { id: ScreenId; labelKey: string; dept: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'tables', labelKey: 'tables', dept: 'tables', icon: LayoutGrid },
  { id: 'pos', labelKey: 'pos', dept: 'pos', icon: ShoppingBag },
  { id: 'cashier', labelKey: 'cashier', dept: 'cashier', icon: CreditCard },
  { id: 'kitchen_kds', labelKey: 'kitchenKds', dept: 'kitchen', icon: ChefHat },
  { id: 'barista_kds', labelKey: 'baristaKds', dept: 'barista', icon: Coffee },
  { id: 'view_print', labelKey: 'viewPrint', dept: 'view_print', icon: Printer },
  { id: 'central_station', labelKey: 'centralStation', dept: 'central', icon: Activity },
  { id: 'admin', labelKey: 'adminPanel', dept: 'admin', icon: Settings },
];

export const AppShell: React.FC<{ children: React.ReactNode; title?: string; hideChrome?: boolean }> = ({
  children,
  hideChrome = false,
}) => {
  const {
    state,
    screen,
    currentStaff,
    cloudUser,
    cloudSyncActive,
    realtimeStatus,
    lastSyncedAt,
    navigate,
    logoutStaff,
    updateSettings,
    markAllNotificationsRead,
    showToast,
    liveUpdateBanner,
    dismissLiveUpdateBanner,
    applyPendingBuildUpdate,
  } = usePOS();
  const [notifOpen, setNotifOpen] = useState(false);

  const unread = state.notifications.filter((n) => !n.read).length;

  const allowedNav = NAV_ITEMS.filter((item) => {
    const override = state.navigationOverrides?.[item.id];
    if (override?.hidden && item.id !== 'admin') return false;
    if (!currentStaff) return item.id === screen;
    if (currentStaff.role === 'admin' || currentStaff.role === 'manager') return true;
    return currentStaff.permissions.allowedDepartments.includes(item.dept as never);
  });

  const handleCloudAuth = async () => {
    try {
      if (cloudUser) {
        await signOutFirebase();
        showToast('Cloud account disconnected', 'info');
      } else {
        await signInWithGoogle();
        showToast('Connected to real-time cloud sync', 'success');
      }
    } catch {
      showToast('Sign-in was cancelled or blocked by popup settings', 'error');
    }
  };

  if (hideChrome) return <>{children}</>;

  return (
    <div className="min-h-screen flex flex-col bg-slate-100 dark:bg-[#080E1E] text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 bg-slate-900 text-white border-b border-slate-800 no-print">
        <div className="max-w-[1600px] mx-auto px-3 sm:px-4 h-15 flex items-center justify-between gap-2.5">
          {/* Brand */}
          <button
            type="button"
            onClick={() => navigate(currentStaff ? 'welcome' : 'login')}
            className="flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {state.settings.logoDataUrl ? (
              <img src={state.settings.logoDataUrl} alt="" className="w-8 h-8 rounded-lg object-cover" />
            ) : (
              <div className="w-8 h-8 rounded-lg btn-pos-gradient flex items-center justify-center">
                <UtensilsCrossed className="w-4 h-4 text-white" />
              </div>
            )}
            <span className="font-display font-bold text-sm tracking-tight hidden xl:inline">
              {state.settings.appName}
            </span>
          </button>

          {/* Horizontal scrollable station nav */}
          <nav className="flex-1 flex items-center gap-1 overflow-x-auto pos-scroll py-1 min-w-0">
            {allowedNav.map((item) => {
              const Icon = item.icon;
              const active = screen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{state.navigationOverrides?.[item.id]?.label || t(state.settings.language, item.labelKey)}</span>
                </button>
              );
            })}
          </nav>

          {/* Utility controls */}
          <div className="flex items-center gap-2 shrink-0">
            <span
              data-testid="sync-status-indicator"
              title={
                lastSyncedAt
                  ? `Last synced: ${new Date(lastSyncedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}`
                  : realtimeStatus === 'online'
                  ? 'Connected to shared database'
                  : realtimeStatus === 'syncing'
                  ? 'Synchronizing changes...'
                  : 'Offline — will auto-reconnect'
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border whitespace-nowrap ${
                realtimeStatus === 'online'
                  ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                  : realtimeStatus === 'syncing'
                  ? 'border-blue-500/35 bg-blue-500/15 text-blue-300'
                  : 'border-rose-500/35 bg-rose-500/15 text-rose-300'
              }`}
            >
              {realtimeStatus === 'syncing' ? (
                <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
              ) : (
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    realtimeStatus === 'online' ? 'bg-emerald-400' : 'bg-rose-400'
                  }`}
                />
              )}
              <span>
                {realtimeStatus === 'online'
                  ? 'Online'
                  : realtimeStatus === 'syncing'
                  ? 'Synchronizing'
                  : 'Offline'}
              </span>
            </span>

            <button
              type="button"
              onClick={handleCloudAuth}
              title={cloudSyncActive ? 'Cloud Sync Active' : 'Connect Google Account for Multi-Device Cloud Sync'}
              className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                cloudSyncActive
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-700 bg-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>{cloudSyncActive ? 'Synced' : 'Cloud'}</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notifications"
                className="p-2 rounded-lg bg-slate-800 text-slate-300 hover:text-white relative cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unread > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-[10px] font-bold text-white flex items-center justify-center">
                    {unread > 9 ? '9+' : unread}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="fixed sm:absolute right-3 sm:right-0 top-14 sm:top-11 w-80 max-w-[92vw] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden z-50">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                    <span className="font-semibold text-sm">Notifications</span>
                    <button
                      type="button"
                      onClick={markAllNotificationsRead}
                      className="text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {state.notifications.length === 0 ? (
                      <div className="p-4 text-xs text-slate-500 text-center">No notifications yet.</div>
                    ) : (
                      state.notifications.slice(0, 12).map((n) => (
                        <div key={n.id} className={`p-3.5 text-xs ${n.read ? 'opacity-65' : 'bg-blue-50/50 dark:bg-blue-950/25'}`}>
                          <div className="font-semibold text-slate-900 dark:text-white">{n.title}</div>
                          <div className="text-slate-600 dark:text-slate-300 mt-0.5">{n.body}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => updateSettings({ darkMode: !state.settings.darkMode })}
              aria-label="Toggle theme"
              className="p-2 rounded-lg bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
            >
              {state.settings.darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {currentStaff && (
              <div
                data-testid="active-user-badge"
                title={`${currentStaff.name} (${currentStaff.role})`}
                className="hidden sm:inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-xl bg-slate-800/90 border border-slate-700/80 max-w-[140px]"
              >
                <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-violet-500 to-indigo-600 text-[10px] font-bold text-white flex items-center justify-center shrink-0">
                  {currentStaff.initials}
                </span>
                <span className="text-xs font-semibold text-slate-100 truncate">
                  {currentStaff.name.split(' ')[0]}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={logoutStaff}
              aria-label="Logout"
              title="Logout"
              className="p-2 rounded-lg bg-slate-800 text-slate-300 hover:bg-rose-600 hover:text-white transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {liveUpdateBanner && (
        <div
          data-testid="live-update-toast"
          className="no-print bg-emerald-600 text-white px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2"
        >
          <span className="font-semibold">
            {liveUpdateBanner.isBuildUpdate
              ? liveUpdateBanner.summary
              : `Live update v${liveUpdateBanner.version} applied automatically: ${liveUpdateBanner.summary}`}
          </span>
          <div className="flex items-center gap-2">
            {liveUpdateBanner.isBuildUpdate && (
              <button
                type="button"
                onClick={() => void applyPendingBuildUpdate(true)}
                className="px-3 py-0.5 rounded bg-white text-emerald-700 hover:bg-emerald-50 font-bold cursor-pointer"
              >
                Apply Now
              </button>
            )}
            <button
              type="button"
              onClick={dismissLiveUpdateBanner}
              className="px-2.5 py-0.5 rounded bg-white/20 hover:bg-white/30 font-bold cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 flex flex-col min-h-0">{children}</main>
    </div>
  );
};
