import React, { useEffect, useState } from 'react';
import {
  Activity,
  LogOut,
  MapPin,
  ShoppingBag,
  UtensilsCrossed,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { PWAInstallButton } from '../common/PWAWidgets';

export const WelcomeDashboard: React.FC = () => {
  const { state, currentStaff, navigate, logoutStaff } = usePOS();
  const { settings, tables, orders } = state;
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  // Derive accurate busy vs available counts from real unpaid orders & table statuses
  const hasUnpaidOrder = (tableId: string, tableNumber: string, currentOrderId: string | null) =>
    orders.some(
      (o) =>
        (o.id === currentOrderId || o.tableId === tableId || o.tableNumber === tableNumber) &&
        !['paid', 'cancelled', 'refunded'].includes(o.status)
    );

  const busyTables = tables.filter((tb) =>
    hasUnpaidOrder(tb.id, tb.number, tb.currentOrderId)
  ).length;
  const availableTables = tables.filter(
    (tb) =>
      !hasUnpaidOrder(tb.id, tb.number, tb.currentOrderId) &&
      tb.status !== 'reserved' &&
      tb.status !== 'cleaning' &&
      tb.status !== 'out_of_service' &&
      tb.status !== 'waiting_payment'
  ).length;

  const canAccessCentral =
    Boolean(currentStaff) &&
    (currentStaff?.role === 'admin' ||
      currentStaff?.role === 'manager' ||
      Boolean(currentStaff?.permissions.allowedDepartments.includes('central')));

  const dateLabel = now.toLocaleDateString([], {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  const timeLabel = now.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return (
    <div
      className="min-h-screen w-full flex items-center justify-center p-4 sm:p-6 relative overflow-hidden text-white"
      style={{
        background:
          'radial-gradient(circle at 20% 20%, rgba(124, 58, 237, 0.32), transparent 46%), radial-gradient(circle at 82% 78%, rgba(59, 130, 246, 0.25), transparent 48%), linear-gradient(150deg, #070C1D 0%, #111839 48%, #24134A 100%)',
      }}
    >
      {/* Subtle ambient depth orbs */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-24 w-72 h-72 rounded-full bg-violet-600/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -right-24 w-80 h-80 rounded-full bg-indigo-500/20 blur-3xl"
      />

      {/* Single compact centered translucent dashboard card */}
      <div className="relative z-10 w-full max-w-[440px] rounded-[28px] border border-white/15 bg-white/[0.08] backdrop-blur-xl shadow-[0_24px_80px_rgba(0,0,0,0.48)] px-6 sm:px-8 py-8 sm:py-9 text-center space-y-6">
        {/* 1. Restaurant Logo */}
        <div className="flex flex-col items-center gap-3">
          {settings.logoDataUrl ? (
            <img
              src={settings.logoDataUrl}
              alt={settings.restaurantName}
              className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover ring-2 ring-white/20 shadow-lg bg-white/10"
            />
          ) : (
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center ring-2 ring-white/20 shadow-lg">
              <UtensilsCrossed className="w-8 h-8 sm:w-9 sm:h-9 text-white" />
            </div>
          )}

          {/* 2. Restaurant Name & 3. Location */}
          <div className="space-y-1">
            <h1 className="font-display text-xl sm:text-2xl font-extrabold uppercase tracking-[0.06em] text-white leading-tight">
              {settings.restaurantName || 'HAMDAAN RESTAURANT'}
            </h1>
            {settings.location && (
              <p className="inline-flex items-center justify-center gap-1 text-xs font-medium text-indigo-200/90">
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                <span>{settings.location}</span>
              </p>
            )}
          </div>
        </div>

        {/* 4. Dynamic Greeting & 5. Current Date and Time */}
        <div className="space-y-1.5 py-1">
          <h2 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-white">
            Welcome, {currentStaff?.name || 'Guest'}!
          </h2>
          <p className="text-xs sm:text-[13px] text-slate-300/90 font-mono-num">
            {dateLabel}
          </p>
          <p className="text-sm font-bold text-violet-200 font-mono-num tracking-wide">
            {timeLabel}
          </p>
        </div>

        {/* 6. Two Small Aligned Statistics Cards */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-white/12 bg-white/[0.06] px-4 py-3.5">
            <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-amber-300/95">
              TABLES BUSY
            </div>
            <div className="font-mono-num text-3xl font-extrabold text-white mt-1 leading-none">
              {busyTables}
            </div>
          </div>
          <div className="rounded-2xl border border-white/12 bg-white/[0.06] px-4 py-3.5">
            <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-emerald-300/95">
              AVAILABLE
            </div>
            <div className="font-mono-num text-3xl font-extrabold text-white mt-1 leading-none">
              {availableTables}
            </div>
          </div>
        </div>

        {state.customModules.some((m) => m.target === 'welcome') && (
          <div className="space-y-2 text-left">
            {state.customModules
              .filter((m) => m.target === 'welcome')
              .slice(0, 2)
              .map((mod) => (
                <div
                  key={mod.id}
                  className="rounded-2xl border border-white/15 bg-white/[0.06] px-4 py-3 text-xs flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-white truncate">{mod.title}</div>
                    <div className="text-[11px] text-indigo-200/85 truncate">{mod.description}</div>
                  </div>
                  {mod.actionScreen && (
                    <button
                      type="button"
                      onClick={() => navigate(mod.actionScreen!)}
                      className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white font-semibold shrink-0 cursor-pointer"
                    >
                      Open
                    </button>
                  )}
                </div>
              ))}
          </div>
        )}

        {/* 7. Large Purple Gradient Primary Action Button */}
        <button
          type="button"
          onClick={() => navigate('tables')}
          className="w-full py-4 px-5 rounded-2xl bg-gradient-to-r from-[#7C3AED] via-[#6D28D9] to-[#4F46E5] hover:brightness-110 active:scale-[0.985] transition-all text-white font-display font-extrabold text-sm sm:text-base tracking-wide uppercase shadow-[0_12px_32px_rgba(109,40,217,0.5)] inline-flex items-center justify-center gap-2.5 cursor-pointer"
        >
          <ShoppingBag className="w-5 h-5 shrink-0" />
          <span>START TAKING ORDERS</span>
        </button>

        {/* 8. Additional Compact Action Buttons */}
        <div className="space-y-2.5 pt-1">
          <PWAInstallButton
            label="INSTALL TABLET APP"
            className="w-full py-2.5 px-4 rounded-xl border border-white/15 bg-white/[0.07] hover:bg-white/[0.13] text-xs font-bold uppercase tracking-wider text-white transition-colors"
          />

          <div className={`grid ${canAccessCentral ? 'grid-cols-2' : 'grid-cols-1'} gap-2.5`}>
            {canAccessCentral && (
              <button
                type="button"
                onClick={() => navigate('central_station')}
                className="py-2.5 px-3 rounded-xl border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-[11px] font-bold uppercase tracking-wider text-indigo-100 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                <span>CENTRAL STATION</span>
              </button>
            )}
            <button
              type="button"
              onClick={logoutStaff}
              className="py-2.5 px-3 rounded-xl border border-rose-400/25 bg-rose-500/10 hover:bg-rose-500/25 text-[11px] font-bold uppercase tracking-wider text-rose-200 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>LOG OUT</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
