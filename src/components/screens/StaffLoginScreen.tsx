import React, { useEffect, useMemo, useState } from 'react';
import {
  ChefHat,
  Coffee,
  Delete,
  Eye,
  EyeOff,
  Lock,
  Moon,
  Printer,
  Search,
  ShieldCheck,
  Sun,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { t } from '../../lib/i18n';
import { StaffMember } from '../../types/pos';
import { PWAInstallButton } from '../common/PWAWidgets';

export const StaffLoginScreen: React.FC = () => {
  const { state, loginStaff, updateSettings, navigate, unlockCentral, unlockViewPrint, showToast } = usePOS();
  const { settings, staff } = state;
  const [search, setSearch] = useState('');
  const [now, setNow] = useState(() => new Date());
  const [selectedStaff, setSelectedStaff] = useState<StaffMember | null>(null);
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [pinError, setPinError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [specialMode, setSpecialMode] = useState<'central' | 'view_print' | null>(null);
  const [showHints, setShowHints] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const activeStaff = useMemo(() => {
    return staff
      .filter((s) => s.active && s.permissions.canLogin)
      .filter((s) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          s.name.toLowerCase().includes(q) ||
          s.role.toLowerCase().includes(q) ||
          s.title.toLowerCase().includes(q)
        );
      });
  }, [staff, search]);

  const handleOpenStaff = (member: StaffMember) => {
    setSpecialMode(null);
    setSelectedStaff(member);
    setPin('');
    setPinError('');
    setShowPin(false);
  };

  const handleManagerLogin = () => {
    const mgr = staff.find((s) => s.active && (s.role === 'admin' || s.role === 'manager'));
    if (mgr) handleOpenStaff(mgr);
  };

  const handleDigit = (d: string) => {
    if (pin.length >= 8) return;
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
          setSpecialMode(null);
          setPin('');
          navigate('central_station');
        }
      } else if (specialMode === 'view_print') {
        const ok = await unlockViewPrint(pin);
        if (!ok) setPinError(t(settings.language, 'incorrectPin'));
        else {
          setSpecialMode(null);
          setPin('');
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

  const modalOpen = Boolean(selectedStaff || specialMode);

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-[#080E1E] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Premium Navy Header */}
      <header className="bg-slate-900 text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {settings.logoDataUrl ? (
              <img
                src={settings.logoDataUrl}
                alt={settings.restaurantName}
                className="w-11 h-11 rounded-xl object-cover bg-slate-800 shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-xl btn-pos-gradient flex items-center justify-center shrink-0">
                <UtensilsCrossed className="w-5 h-5 text-white" />
              </div>
            )}
            <div className="min-w-0">
              <div className="font-display font-bold text-lg sm:text-xl tracking-tight truncate">
                {settings.restaurantName}
              </div>
              <div className="text-xs text-slate-300 flex items-center gap-2 truncate">
                <span>{t(settings.language, 'centralWaiterStation')}</span>
                <span aria-hidden="true">·</span>
                <span>{t(settings.language, 'sharedCounterTerminal')}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <div className="hidden sm:block text-right pr-3 border-r border-slate-700/80">
              <div className="font-mono-num text-base font-semibold leading-tight">
                {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </div>
              <div className="text-xs text-slate-400">
                {now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => updateSettings({ darkMode: !settings.darkMode })}
              aria-label="Toggle dark mode"
              className="p-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700 transition-colors cursor-pointer"
            >
              {settings.darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={handleManagerLogin}
              className="btn-pos-gradient px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{t(settings.language, 'managerLogin')}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Staff Selection Grid */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
              {settings.appName}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 flex items-center gap-2">
              <Users className="w-4 h-4" />
              <span>
                {activeStaff.length} {t(settings.language, 'availableEmployees')}
              </span>
              <span aria-hidden="true">·</span>
              <span>Select your profile to sign in with your PIN</span>
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="relative min-w-[260px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t(settings.language, 'searchStaff')}
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowHints((v) => !v)}
              className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-blue-500/50 whitespace-nowrap cursor-pointer"
            >
              {showHints ? 'Hide Default PINs' : 'View Default PINs'}
            </button>
          </div>
        </div>

        {showHints && (
          <div className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/80 dark:bg-blue-950/30 p-4 text-xs text-slate-700 dark:text-slate-200 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
            <div><span className="font-semibold">Admin:</span> 2288</div>
            <div><span className="font-semibold">Manager:</span> 1111</div>
            <div><span className="font-semibold">Cashier:</span> 2222</div>
            <div><span className="font-semibold">Waiters:</span> 3333 / 4444</div>
            <div><span className="font-semibold">Kitchen:</span> 5555</div>
            <div><span className="font-semibold">Barista:</span> 6666</div>
            <div><span className="font-semibold">Inventory:</span> 7777</div>
            <div><span className="font-semibold">Accountant:</span> 7070</div>
            <div><span className="font-semibold">Central Station:</span> 9999</div>
            <div><span className="font-semibold">View & Print:</span> 8888</div>
          </div>
        )}

        {/* Staff Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {activeStaff.map((member) => (
            <button
              key={member.id}
              type="button"
              onClick={() => handleOpenStaff(member)}
              className="group text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 hover:border-blue-500/70 dark:hover:border-blue-400/60 hover:-translate-y-0.5 transition-all cursor-pointer flex items-center gap-4 shadow-sm"
            >
              {member.photoUrl ? (
                <img
                  src={member.photoUrl}
                  alt={member.name}
                  className="w-14 h-14 rounded-2xl object-cover shrink-0"
                />
              ) : (
                <div
                  className={`w-14 h-14 rounded-2xl bg-gradient-to-br ${member.avatarColor} text-white font-display font-bold text-lg flex items-center justify-center shrink-0 shadow-sm`}
                >
                  {member.initials}
                </div>
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="font-display font-bold text-base text-slate-900 dark:text-white truncate group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                  {member.name}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 truncate capitalize">
                  {roleIcon(member.role)}
                  <span>{member.title || member.role}</span>
                </div>
                <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {member.online ? (
                    <span className="text-emerald-600 dark:text-emerald-400">{t(settings.language, 'online')}</span>
                  ) : (
                    <span className="text-slate-400">{t(settings.language, 'offline')}</span>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>

        {/* Dedicated Secondary Terminals */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setSelectedStaff(null);
                setSpecialMode('central');
                setPin('');
                setPinError('');
              }}
              className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] text-sm font-medium text-slate-800 dark:text-slate-100 hover:border-blue-500/60 inline-flex items-center gap-2 cursor-pointer"
            >
              <Lock className="w-4 h-4 text-blue-500" />
              <span>{t(settings.language, 'centralStation')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedStaff(null);
                setSpecialMode('view_print');
                setPin('');
                setPinError('');
              }}
              className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] text-sm font-medium text-slate-800 dark:text-slate-100 hover:border-blue-500/60 inline-flex items-center gap-2 cursor-pointer"
            >
              <Printer className="w-4 h-4 text-violet-500" />
              <span>{t(settings.language, 'viewPrint')} Terminal</span>
            </button>
          </div>
          <PWAInstallButton label={t(settings.language, 'installTabletApp')} />
        </div>
      </main>

      {/* Large Centered PIN Login Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4">
          <form
            onSubmit={handleUnlock}
            className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] shadow-2xl overflow-hidden"
          >
            <div className="bg-slate-900 text-white px-6 py-5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                {selectedStaff ? (
                  <div
                    className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${selectedStaff.avatarColor} font-display font-bold text-base flex items-center justify-center shrink-0`}
                  >
                    {selectedStaff.initials}
                  </div>
                ) : (
                  <div className="w-12 h-12 rounded-2xl btn-pos-gradient flex items-center justify-center shrink-0">
                    {specialMode === 'central' ? <Lock className="w-5 h-5" /> : <Printer className="w-5 h-5" />}
                  </div>
                )}
                <div className="min-w-0">
                  <h2 className="font-display font-bold text-lg truncate">
                    {selectedStaff
                      ? selectedStaff.name
                      : specialMode === 'central'
                      ? 'Central Station Access'
                      : 'View & Print Terminal'}
                  </h2>
                  <p className="text-xs text-slate-300 truncate capitalize">
                    {selectedStaff
                      ? `${selectedStaff.title} · ${selectedStaff.role}`
                      : 'Separate secure terminal PIN required'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedStaff(null);
                  setSpecialMode(null);
                }}
                className="p-2 rounded-xl hover:bg-slate-800 text-slate-300 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              <div className="space-y-2">
                <label className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
                  {t(settings.language, 'enterPin')}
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
                    className="w-full text-center font-mono-num text-2xl tracking-[0.35em] px-12 py-3.5 rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((v) => !v)}
                    aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                  >
                    {showPin ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
                {pinError && (
                  <p className="text-xs font-medium text-rose-600 dark:text-rose-400 text-center">
                    {pinError}
                  </p>
                )}
              </div>

              {/* Numeric Keypad */}
              <div className="grid grid-cols-3 gap-2.5">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => handleDigit(d)}
                    className="h-14 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 font-mono-num text-xl font-semibold text-slate-900 dark:text-white hover:bg-blue-50 dark:hover:bg-slate-700 active:scale-95 transition-all cursor-pointer"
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
                  className="h-14 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                >
                  {t(settings.language, 'clear')}
                </button>
                <button
                  type="button"
                  onClick={() => handleDigit('0')}
                  className="h-14 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 font-mono-num text-xl font-semibold text-slate-900 dark:text-white hover:bg-blue-50 dark:hover:bg-slate-700 active:scale-95 transition-all cursor-pointer"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={() => setPin((p) => p.slice(0, -1))}
                  aria-label="Backspace"
                  className="h-14 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center cursor-pointer"
                >
                  <Delete className="w-5 h-5" />
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting || !pin.trim()}
                className="btn-pos-gradient w-full py-3.5 rounded-2xl text-sm font-bold disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Verifying...' : t(settings.language, 'unlockStartPos')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
