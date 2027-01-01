import React, { useEffect, useMemo, useState } from 'react';
import {
  BatteryLow,
  ChefHat,
  Coffee,
  Delete,
  Eye,
  EyeOff,
  Lock,
  Phone,
  Printer,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
  UtensilsCrossed,
  WifiOff,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { t } from '../../lib/i18n';
import { useOnlineStatus } from '../../lib/usePWAInstall';
import { filterStaffByQuery, getStaffRoleBadgeClasses } from '../../lib/staffUtils';
import { getSystemLinkById, PENDING_LINK_STORAGE_KEY } from '../../lib/appSharing';
import { StaffMember } from '../../types/pos';
import { PWAInstallButton } from '../common/PWAWidgets';

interface BatteryManagerLike extends EventTarget {
  level: number;
  charging: boolean;
}

interface NavigatorWithBattery extends Navigator {
  getBattery?: () => Promise<BatteryManagerLike>;
}

const LOW_BATTERY_THRESHOLD = 0.25;

export const StaffLoginScreen: React.FC = () => {
  const { state, loginStaff, navigate, unlockCentral, unlockViewPrint, showToast } = usePOS();
  const { settings, staff } = state;
  const isOnline = useOnlineStatus();

  const [search, setSearch] = useState('');
  const [viewFilter, setViewFilter] = useState<'waiters' | 'all'>('waiters');
  const [now, setNow] = useState(() => new Date());
  const [selectedStaff, setSelectedStaff] = useState<StaffMember | null>(null);
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [pinError, setPinError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [specialMode, setSpecialMode] = useState<'central' | 'view_print' | null>(null);
  const [managerMode, setManagerMode] = useState(false);
  const [showHints, setShowHints] = useState(false);
  const [pendingLinkId, setPendingLinkId] = useState<string | null>(() => {
    try {
      return typeof window !== 'undefined' ? sessionStorage.getItem(PENDING_LINK_STORAGE_KEY) : null;
    } catch {
      return null;
    }
  });

  // Dynamic battery detection (gracefully omitted on browsers without Battery Status API)
  const [batteryLevel, setBatteryLevel] = useState<number | null>(null);
  const [batteryCharging, setBatteryCharging] = useState<boolean>(true);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const nav = navigator as NavigatorWithBattery;
    if (typeof nav.getBattery !== 'function') return;
    let active = true;
    let manager: BatteryManagerLike | null = null;
    const sync = () => {
      if (!active || !manager) return;
      setBatteryLevel(manager.level);
      setBatteryCharging(manager.charging);
    };
    nav
      .getBattery()
      .then((bat) => {
        if (!active) return;
        manager = bat;
        sync();
        bat.addEventListener('levelchange', sync);
        bat.addEventListener('chargingchange', sync);
      })
      .catch(() => {
        // Browser declined battery status access; ignore cleanly.
      });
    return () => {
      active = false;
      if (manager) {
        manager.removeEventListener('levelchange', sync);
        manager.removeEventListener('chargingchange', sync);
      }
    };
  }, []);

  const isLowBattery =
    batteryLevel !== null && !batteryCharging && batteryLevel <= LOW_BATTERY_THRESHOLD;
  const showDeviceBanner = !isOnline || isLowBattery;

  const allActiveWaiters = useMemo(
    () => staff.filter((s) => s.active && s.permissions.canLogin && s.role === 'waiter'),
    [staff]
  );

  const onlineWaitersCount = useMemo(
    () => allActiveWaiters.filter((w) => w.online).length,
    [allActiveWaiters]
  );

  const managersAndAdmins = useMemo(
    () => staff.filter((s) => s.active && s.permissions.canLogin && (s.role === 'admin' || s.role === 'manager')),
    [staff]
  );

  const filteredStaff = useMemo(
    () => filterStaffByQuery(staff, search, viewFilter === 'waiters'),
    [staff, search, viewFilter]
  );

  const modalOpen = Boolean(selectedStaff || specialMode);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedStaff(null);
        setSpecialMode(null);
        setManagerMode(false);
        setPin('');
        setPinError('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen]);

  const handleOpenStaff = (member: StaffMember, isManagerSwitch = false) => {
    setSpecialMode(null);
    setManagerMode(isManagerSwitch);
    setSelectedStaff(member);
    setPin('');
    setPinError('');
    setShowPin(false);
  };

  const handleManagerLogin = () => {
    const firstMgr = managersAndAdmins[0];
    if (firstMgr) {
      handleOpenStaff(firstMgr, true);
    } else {
      showToast('No active Manager or Admin account found.', 'error');
    }
  };

  const handleCloseModal = () => {
    setSelectedStaff(null);
    setSpecialMode(null);
    setManagerMode(false);
    setPin('');
    setPinError('');
  };

  const handleDigit = (d: string) => {
    if (pin.length >= 12) return;
    setPin((prev) => prev + d);
    setPinError('');
  };

  const handleUnlock = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!pin.trim() || submitting) return;
    setSubmitting(true);
    setPinError('');
    try {
      if (specialMode === 'central') {
        const ok = await unlockCentral(pin);
        if (!ok) setPinError(t(settings.language, 'incorrectPin'));
        else {
          handleCloseModal();
          navigate('central_station');
        }
      } else if (specialMode === 'view_print') {
        const ok = await unlockViewPrint(pin);
        if (!ok) setPinError(t(settings.language, 'incorrectPin'));
        else {
          handleCloseModal();
          navigate('view_print');
        }
      } else if (selectedStaff) {
        const res = await loginStaff(selectedStaff.id, pin);
        if (!res.ok) {
          setPinError(res.error || t(settings.language, 'incorrectPin'));
          setPin('');
        } else {
          showToast(`Welcome back, ${selectedStaff.name}`, 'success');
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const roleIcon = (role: StaffMember['role']) => {
    if (role === 'kitchen') return <ChefHat className="w-3.5 h-3.5" />;
    if (role === 'barista') return <Coffee className="w-3.5 h-3.5" />;
    if (role === 'admin' || role === 'manager') return <ShieldCheck className="w-3.5 h-3.5" />;
    return <UtensilsCrossed className="w-3.5 h-3.5" />;
  };

  const timeString = now.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const dateString = now.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div className="min-h-screen bg-[#19263A] text-white flex flex-col relative overflow-x-hidden">
      {/* Subtle ambient radial vignette for dark navy depth */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(56,92,155,0.28),_transparent_55%),radial-gradient(ellipse_at_bottom_right,_rgba(124,58,237,0.14),_transparent_48%)]"
      />

      {/* 1. TOP HEADER — Dark Navy */}
      <header className="relative z-10 bg-[#131E30]/95 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-5 flex flex-wrap items-center justify-between gap-4">
          {/* Left: Logo + Name + Green Badge + Subtitle */}
          <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
            {settings.logoDataUrl ? (
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-[#1E2E47] border border-slate-600/50 p-1 shadow-lg shrink-0 overflow-hidden">
                <img
                  src={settings.logoDataUrl}
                  alt={settings.restaurantName}
                  className="w-full h-full rounded-xl object-cover"
                />
              </div>
            ) : (
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-600 to-blue-600 border border-indigo-400/40 shadow-lg shadow-indigo-950/60 flex items-center justify-center shrink-0">
                <UtensilsCrossed className="w-6 h-6 text-white" />
              </div>
            )}

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-display font-extrabold text-xl sm:text-2xl tracking-tight text-white uppercase truncate">
                  {settings.restaurantName || 'THE VILLAGE'}
                </h1>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-[10px] sm:text-[11px] font-bold tracking-wider uppercase whitespace-nowrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  CENTRAL WAITER STATION
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-400 font-medium truncate">
                Shared Counter Terminal
              </p>
            </div>
          </div>

          {/* Right: Live Digital Clock + Date + Manager Login */}
          <div className="flex items-center gap-4 sm:gap-5 shrink-0 ml-auto">
            <div className="text-right leading-tight">
              <div className="font-mono-num text-xl sm:text-2xl font-bold tracking-wider text-white">
                {timeString}
              </div>
              <div className="text-[11px] sm:text-xs text-slate-400 mt-0.5">
                {dateString}
              </div>
            </div>

            <div className="hidden sm:block h-10 w-px bg-slate-700/70" aria-hidden="true" />

            <button
              type="button"
              onClick={handleManagerLogin}
              className="px-4 py-2.5 rounded-xl bg-[#22324B] hover:bg-[#2A3E5C] border border-slate-500/40 hover:border-slate-400/60 text-sm font-semibold text-white inline-flex items-center gap-2 whitespace-nowrap shadow-sm transition-all cursor-pointer active:scale-[0.98]"
            >
              <Lock className="w-4 h-4 text-amber-300" />
              <span>Manager Login</span>
            </button>
          </div>
        </div>
        {/* Thin horizontal divider */}
        <div className="h-px w-full bg-gradient-to-r from-transparent via-slate-600/60 to-transparent" />
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        {(() => {
          const pendingDef = getSystemLinkById(pendingLinkId);
          if (!pendingDef || pendingDef.id === 'main' || pendingDef.id === 'staff') return null;
          return (
            <div className="w-full rounded-2xl bg-blue-500/15 border border-blue-400/35 px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm">
              <div className="text-blue-200">
                Opening <strong className="text-white">{pendingDef.label.replace(' URL', '')}</strong> — sign in with your authorized staff PIN to continue.
              </div>
              <button
                type="button"
                onClick={() => {
                  try {
                    sessionStorage.removeItem(PENDING_LINK_STORAGE_KEY);
                  } catch {
                    // ignore storage errors
                  }
                  setPendingLinkId(null);
                }}
                className="text-blue-300 hover:text-white cursor-pointer shrink-0"
                aria-label="Dismiss direct link notice"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          );
        })()}
        {/* 2. DEVICE STATUS NOTIFICATION — Shown dynamically when battery low or offline */}
        {showDeviceBanner && (
          <div
            role="alert"
            className="w-full rounded-2xl bg-[#1E2A3D]/85 backdrop-blur-md border border-amber-400/35 px-4 sm:px-6 py-4 flex items-start sm:items-center gap-4 shadow-lg shadow-amber-950/20"
          >
            <div className="w-11 h-11 rounded-xl bg-amber-400/15 border border-amber-400/40 flex items-center justify-center shrink-0">
              {!isOnline ? (
                <WifiOff className="w-5 h-5 text-amber-300" />
              ) : (
                <BatteryLow className="w-5 h-5 text-amber-300" />
              )}
            </div>
            <div className="flex-1 min-w-0 space-y-0.5">
              <div className="text-sm sm:text-base font-bold text-amber-300 tracking-tight">
                Tablet Battery Low or Device Offline?
              </div>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Tap your name below and enter your password or PIN to immediately start taking customer orders on this shared computer.
              </p>
            </div>
            <div className="hidden md:flex flex-col items-end text-right shrink-0 gap-1">
              {!isOnline && (
                <span className="px-2.5 py-0.5 rounded-md bg-rose-500/20 border border-rose-400/40 text-rose-300 text-[11px] font-bold uppercase tracking-wide">
                  Device Offline
                </span>
              )}
              {isLowBattery && batteryLevel !== null && (
                <span className="px-2.5 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[11px] font-bold font-mono-num uppercase tracking-wide">
                  Battery {Math.round(batteryLevel * 100)}%
                </span>
              )}
            </div>
          </div>
        )}

        {/* 3. WAITER SEARCH */}
        <div className="relative">
          <Search className="w-5 h-5 text-slate-400 absolute left-4 sm:left-5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Type name or phone to filter waiters..."
            aria-label="Filter waiters by name or phone"
            className="w-full pl-12 sm:pl-14 pr-12 py-4 rounded-2xl bg-[#131E30]/90 border border-slate-600/45 text-base text-white placeholder:text-slate-400 focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/30 shadow-inner transition-all"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-4 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700/60 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* 4. WAITER AVAILABILITY BAR */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-sm sm:text-base font-semibold text-white">
              <Users className="w-4 h-4 text-emerald-400" />
              <span>
                {viewFilter === 'waiters'
                  ? `${filteredStaff.length} of ${allActiveWaiters.length} Waiters Available`
                  : `${filteredStaff.length} Staff Accounts`}
              </span>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-400/25 text-emerald-300 text-xs font-medium">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              {onlineWaitersCount} online now
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex rounded-xl bg-[#131E30] border border-slate-600/40 p-1">
              <button
                type="button"
                onClick={() => setViewFilter('waiters')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  viewFilter === 'waiters'
                    ? 'bg-violet-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Waiters ({allActiveWaiters.length})
              </button>
              <button
                type="button"
                onClick={() => setViewFilter('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  viewFilter === 'all'
                    ? 'bg-violet-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                All Staff
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowHints((v) => !v)}
              className="px-3 py-2 rounded-xl border border-slate-600/40 bg-[#131E30] text-xs font-medium text-slate-300 hover:text-white hover:border-slate-500 transition-colors cursor-pointer"
            >
              {showHints ? 'Hide Default PINs' : 'View Default PINs'}
            </button>
          </div>
        </div>

        {showHints && (
          <div className="rounded-2xl border border-indigo-400/30 bg-[#131E30]/90 p-4 text-xs text-slate-300 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
            <div><span className="font-semibold text-white">Admin:</span> 2288</div>
            <div><span className="font-semibold text-white">Manager:</span> 1111</div>
            <div><span className="font-semibold text-white">Cashier:</span> 2222</div>
            <div><span className="font-semibold text-white">Waiters:</span> 3333 / 4444 / 3434–3737</div>
            <div><span className="font-semibold text-white">Kitchen:</span> 5555</div>
            <div><span className="font-semibold text-white">Barista:</span> 6666</div>
            <div><span className="font-semibold text-white">Inventory:</span> 7777</div>
            <div><span className="font-semibold text-white">Accountant:</span> 7070</div>
            <div><span className="font-semibold text-white">Central Station:</span> 9999</div>
            <div><span className="font-semibold text-white">View & Print:</span> 8888</div>
          </div>
        )}

        {/* 5. TWO-COLUMN GRID OF WAITER PROFILE CARDS */}
        {filteredStaff.length === 0 ? (
          <div className="rounded-2xl border border-slate-700/60 bg-[#22324B]/60 py-14 px-6 text-center space-y-2">
            <Users className="w-8 h-8 text-slate-500 mx-auto" />
            <p className="text-base font-semibold text-white">No matching staff found</p>
            <p className="text-xs text-slate-400">
              Try clearing your search or switching to All Staff.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
            {filteredStaff.map((member) => {
              const isSelected = selectedStaff?.id === member.id && !specialMode;
              return (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => handleOpenStaff(member, false)}
                  className={`group text-left rounded-2xl p-5 sm:p-6 transition-all duration-200 cursor-pointer flex flex-col gap-5 border active:scale-[0.99] ${
                    isSelected
                      ? 'bg-[#253652] border-violet-500 ring-1 ring-violet-400/50 shadow-[0_0_28px_rgba(139,92,246,0.42)]'
                      : 'bg-[#22324B]/90 border-slate-600/40 hover:bg-[#263854] hover:border-violet-400/60 hover:shadow-[0_10px_28px_rgba(15,23,42,0.4)]'
                  }`}
                >
                  {/* Profile Row: Avatar + Online Dot + Name + Role Badge */}
                  <div className="flex items-center gap-4">
                    <div className="relative shrink-0">
                      {member.photoUrl ? (
                        <img
                          src={member.photoUrl}
                          alt={member.name}
                          className="w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-2xl object-cover border border-white/15 shadow-lg"
                        />
                      ) : (
                        <div
                          className={`w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-2xl bg-gradient-to-br ${member.avatarColor} text-white font-display font-extrabold text-xl sm:text-2xl flex items-center justify-center shadow-lg border border-white/15`}
                        >
                          {member.initials}
                        </div>
                      )}
                      {/* Online / Offline status indicator */}
                      <span
                        title={member.online ? 'Online' : 'Offline'}
                        className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-[3px] border-[#22324B] ${
                          member.online
                            ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]'
                            : 'bg-slate-500'
                        }`}
                      />
                    </div>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="font-display font-bold text-lg sm:text-xl text-white truncate group-hover:text-violet-200 transition-colors">
                        {member.name}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-[11px] font-bold tracking-wider uppercase ${getStaffRoleBadgeClasses(member.role)}`}
                        >
                          {roleIcon(member.role)}
                          <span>{member.role}</span>
                        </span>
                        <span
                          className={`text-xs font-medium ${
                            member.online ? 'text-emerald-300' : 'text-slate-400'
                          }`}
                        >
                          {member.online ? 'Online' : 'Offline'}
                        </span>
                      </div>

                      {member.phone && (
                        <div className="text-xs text-slate-400 font-mono-num flex items-center gap-1.5 truncate">
                          <Phone className="w-3 h-3 shrink-0" />
                          <span>{member.phone}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Large Interactive Tap to Sign In Button */}
                  <div
                    className={`w-full py-3 sm:py-3.5 px-4 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all duration-200 ${
                      isSelected
                        ? 'bg-gradient-to-r from-violet-600 via-purple-600 to-indigo-600 text-white shadow-lg shadow-purple-950/60'
                        : 'bg-[#162236] text-slate-200 border border-slate-600/45 group-hover:bg-gradient-to-r group-hover:from-violet-600 group-hover:to-purple-600 group-hover:text-white group-hover:border-violet-400/50'
                    }`}
                  >
                    <UserCheck className="w-4 h-4" />
                    <span>Tap to Sign In</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Secondary Dedicated Terminals & PWA Install */}
        <div className="pt-5 border-t border-slate-700/50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setSelectedStaff(null);
                setManagerMode(false);
                setSpecialMode('central');
                setPin('');
                setPinError('');
              }}
              className="px-4 py-2.5 rounded-xl border border-slate-600/45 bg-[#131E30]/90 hover:bg-[#1E2E47] text-xs sm:text-sm font-medium text-slate-200 hover:border-blue-400/50 inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Lock className="w-4 h-4 text-sky-400" />
              <span>{t(settings.language, 'centralStation')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedStaff(null);
                setManagerMode(false);
                setSpecialMode('view_print');
                setPin('');
                setPinError('');
              }}
              className="px-4 py-2.5 rounded-xl border border-slate-600/45 bg-[#131E30]/90 hover:bg-[#1E2E47] text-xs sm:text-sm font-medium text-slate-200 hover:border-violet-400/50 inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4 text-violet-400" />
              <span>{t(settings.language, 'viewPrint')} Terminal</span>
            </button>
          </div>
          <PWAInstallButton label={t(settings.language, 'installTabletApp')} />
        </div>
      </main>

      {/* SECURE PIN / PASSWORD LOGIN MODAL */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleCloseModal();
          }}
        >
          <form
            onSubmit={handleUnlock}
            className="w-full max-w-md rounded-3xl border border-violet-500/40 bg-[#1B2940] shadow-[0_0_50px_rgba(124,58,237,0.28)] overflow-hidden"
          >
            {/* Modal Header */}
            <div className="bg-[#121D2E] px-6 py-5 flex items-center justify-between gap-4 border-b border-slate-700/60">
              <div className="flex items-center gap-3.5 min-w-0">
                {selectedStaff ? (
                  <div className="relative shrink-0">
                    {selectedStaff.photoUrl ? (
                      <img
                        src={selectedStaff.photoUrl}
                        alt={selectedStaff.name}
                        className="w-13 h-13 rounded-2xl object-cover border border-white/15"
                      />
                    ) : (
                      <div
                        className={`w-13 h-13 rounded-2xl bg-gradient-to-br ${selectedStaff.avatarColor} font-display font-bold text-lg flex items-center justify-center text-white border border-white/15`}
                      >
                        {selectedStaff.initials}
                      </div>
                    )}
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-[#121D2E] ${
                        selectedStaff.online ? 'bg-emerald-400' : 'bg-slate-500'
                      }`}
                    />
                  </div>
                ) : (
                  <div className="w-13 h-13 rounded-2xl bg-gradient-to-br from-violet-600 to-indigo-600 flex items-center justify-center shrink-0">
                    {specialMode === 'central' ? <Lock className="w-5 h-5 text-white" /> : <Printer className="w-5 h-5 text-white" />}
                  </div>
                )}
                <div className="min-w-0">
                  <h2 className="font-display font-bold text-lg text-white truncate">
                    {selectedStaff
                      ? selectedStaff.name
                      : specialMode === 'central'
                      ? 'Central Station Access'
                      : 'View & Print Terminal'}
                  </h2>
                  <p className="text-xs text-slate-400 truncate capitalize">
                    {selectedStaff
                      ? `${selectedStaff.title} · ${selectedStaff.role}${selectedStaff.phone ? ` · ${selectedStaff.phone}` : ''}`
                      : 'Separate secure terminal PIN required'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                aria-label="Close login dialog"
                className="p-2 rounded-xl hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {/* Quick switch between Admin / Manager accounts when opened from Manager Login */}
              {managerMode && managersAndAdmins.length > 1 && (
                <div className="flex flex-wrap gap-2">
                  {managersAndAdmins.map((mgr) => (
                    <button
                      key={mgr.id}
                      type="button"
                      onClick={() => handleOpenStaff(mgr, true)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        selectedStaff?.id === mgr.id
                          ? 'bg-violet-600/25 border-violet-400 text-violet-200'
                          : 'bg-[#121D2E] border-slate-700 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {mgr.name} · {mgr.role}
                    </button>
                  ))}
                </div>
              )}

              {/* PIN / Password Field */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-slate-300 block">
                  Enter your PIN or Password
                </label>
                <div className="relative">
                  <input
                    type={showPin ? 'text' : 'password'}
                    value={pin}
                    autoFocus
                    onChange={(e) => {
                      setPin(e.target.value);
                      setPinError('');
                    }}
                    placeholder="••••"
                    className="w-full text-center font-mono-num text-2xl tracking-[0.35em] px-12 py-3.5 rounded-2xl border border-slate-600/70 bg-[#121D2E] text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/30"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((v) => !v)}
                    aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
                  >
                    {showPin ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
                {pinError && (
                  <p className="text-xs font-medium text-rose-400 text-center">
                    {pinError}
                  </p>
                )}
              </div>

              {/* Touch-Friendly Numeric Keypad */}
              <div className="grid grid-cols-3 gap-2.5">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => handleDigit(d)}
                    className="h-14 rounded-2xl border border-slate-600/50 bg-[#22324B] hover:bg-[#2B3F5E] active:scale-95 font-mono-num text-xl font-semibold text-white transition-all cursor-pointer"
                  >
                    {d}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setPin('');
                    setPinError('');
                  }}
                  className="h-14 rounded-2xl border border-slate-600/50 bg-[#162236] hover:bg-[#1E2E47] text-sm font-semibold text-slate-300 cursor-pointer"
                >
                  {t(settings.language, 'clear')}
                </button>
                <button
                  type="button"
                  onClick={() => handleDigit('0')}
                  className="h-14 rounded-2xl border border-slate-600/50 bg-[#22324B] hover:bg-[#2B3F5E] active:scale-95 font-mono-num text-xl font-semibold text-white transition-all cursor-pointer"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={() => setPin((p) => p.slice(0, -1))}
                  aria-label="Backspace"
                  className="h-14 rounded-2xl border border-slate-600/50 bg-[#162236] hover:bg-[#1E2E47] text-slate-300 flex items-center justify-center cursor-pointer"
                >
                  <Delete className="w-5 h-5" />
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting || !pin.trim()}
                className="w-full py-3.5 rounded-2xl text-sm font-bold text-white bg-gradient-to-r from-violet-600 via-purple-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 shadow-lg shadow-purple-950/50 disabled:opacity-50 transition-all cursor-pointer"
              >
                {submitting ? 'Verifying...' : 'Sign In & Open Dashboard'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
