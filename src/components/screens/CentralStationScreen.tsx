import React, { useState } from 'react';
import {
  Activity,
  Bell,
  ChefHat,
  Coffee,
  CreditCard,
  LayoutGrid,
  Lock,
  Monitor,
  Users,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { formatMoney } from '../../types/pos';

export const CentralStationScreen: React.FC = () => {
  const {
    state,
    currentStaff,
    centralUnlocked,
    unlockCentral,
    openShift,
    navigate,
  } = usePOS();
  const { settings, orders, tables, staff, terminals, auditLogs, notifications } = state;

  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  const authorized = centralUnlocked || currentStaff?.role === 'admin';

  if (!authorized) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await unlockCentral(pin);
            if (!ok) setError('Incorrect Central Station PIN.');
          }}
          className="w-full max-w-sm rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-6 space-y-4 shadow-xl"
        >
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl btn-pos-gradient flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display font-bold text-lg">Central Station</h2>
              <p className="text-xs text-slate-500">Separate management PIN required</p>
            </div>
          </div>
          <input
            type="password"
            value={pin}
            onChange={(e) => {
              setPin(e.target.value);
              setError('');
            }}
            placeholder="••••"
            className="w-full text-center font-mono-num text-xl tracking-[0.35em] px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
          />
          {error && <p className="text-xs text-rose-500 text-center">{error}</p>}
          <button type="submit" className="btn-pos-gradient w-full py-3 rounded-xl text-sm font-bold cursor-pointer">
            Unlock Central Station
          </button>
          <button type="button" onClick={() => navigate('login')} className="w-full text-xs text-slate-500 hover:underline cursor-pointer">
            Return to Counter
          </button>
        </form>
      </div>
    );
  }

  const paidRevenue = orders.filter((o) => o.status === 'paid').reduce((s, o) => s + o.total, 0);
  const occupiedCount = tables.filter((t) => t.status === 'occupied').length;
  const kitchenPending = orders.filter((o) => o.kitchenStatus === 'pending' || o.kitchenStatus === 'in_progress').length;
  const baristaPending = orders.filter((o) => o.baristaStatus === 'pending' || o.baristaStatus === 'in_progress').length;
  const onlineStaff = staff.filter((s) => s.online);

  return (
    <div className="flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <Activity className="w-6 h-6 text-blue-500" />
            <span>Central Station</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Live branch activity, active terminals, kitchen & bar queues, and sales monitoring
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <div className="text-xs font-semibold">
            {openShift ? (
              <span className="text-emerald-600 dark:text-emerald-400">
                Cashier Shift Open · {openShift.cashierName}
              </span>
            ) : (
              <span className="text-amber-600 dark:text-amber-400">Cashier Shift Closed</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => navigate('login')}
            className="btn-pos-gradient px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer"
          >
            Open Waiter Station
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5">
          <div className="text-xs text-slate-500 flex items-center gap-1.5"><CreditCard className="w-3.5 h-3.5" /> Paid Sales</div>
          <div className="font-mono-num text-2xl font-bold text-blue-600 dark:text-blue-400 mt-1">
            {formatMoney(paidRevenue, settings.currency, settings.exchangeRate)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5">
          <div className="text-xs text-slate-500 flex items-center gap-1.5"><LayoutGrid className="w-3.5 h-3.5" /> Occupancy</div>
          <div className="font-mono-num text-2xl font-bold mt-1">
            {occupiedCount} / {tables.length}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5">
          <div className="text-xs text-slate-500 flex items-center gap-1.5"><ChefHat className="w-3.5 h-3.5" /> Kitchen Queue</div>
          <div className="font-mono-num text-2xl font-bold text-amber-500 mt-1">{kitchenPending}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5">
          <div className="text-xs text-slate-500 flex items-center gap-1.5"><Coffee className="w-3.5 h-3.5" /> Barista Queue</div>
          <div className="font-mono-num text-2xl font-bold text-rose-500 mt-1">{baristaPending}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5">
          <div className="text-xs text-slate-500 flex items-center gap-1.5"><Users className="w-3.5 h-3.5" /> Online Staff</div>
          <div className="font-mono-num text-2xl font-bold text-emerald-500 mt-1">{onlineStaff.length}</div>
        </div>
      </div>

      {/* Terminals + Online Staff + Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-3">
          <h3 className="font-display font-bold text-base flex items-center gap-2">
            <Monitor className="w-4 h-4 text-blue-500" /> Active Terminals
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {terminals.map((term) => (
              <div key={term.id} className="py-2.5 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-slate-900 dark:text-white">{term.label}</div>
                  <div className="text-slate-500 capitalize">{term.type} · {term.staffName}</div>
                </div>
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Active</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-3">
          <h3 className="font-display font-bold text-base flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-500" /> Active Staff Sessions
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {onlineStaff.map((s) => (
              <div key={s.id} className="py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="relative shrink-0">
                    {s.photoUrl ? (
                      <img src={s.photoUrl} alt={s.name} className="w-8 h-8 rounded-lg object-cover" />
                    ) : (
                      <div className={`w-8 h-8 rounded-lg bg-gradient-to-br ${s.avatarColor} text-white font-bold text-[11px] flex items-center justify-center`}>
                        {s.initials}
                      </div>
                    )}
                    <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white dark:border-[#111C35]" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{s.name}</div>
                    <div className="text-slate-500 capitalize truncate">
                      {s.title}{s.phone ? ` · ${s.phone}` : ''}
                    </div>
                  </div>
                </div>
                <span className="text-slate-400 font-mono-num shrink-0">
                  {new Date(s.lastActiveAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-3">
          <h3 className="font-display font-bold text-base flex items-center gap-2">
            <Bell className="w-4 h-4 text-amber-500" /> System Notifications
          </h3>
          <div className="space-y-2 max-h-64 overflow-y-auto text-xs">
            {notifications.slice(0, 8).map((n) => (
              <div key={n.id} className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3">
                <div className="font-semibold">{n.title}</div>
                <div className="text-slate-500 mt-0.5">{n.body}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Live Audit Log */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-3">
        <h3 className="font-display font-bold text-base">Live Staff Activity Log</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                <th className="p-2.5">Time</th>
                <th className="p-2.5">Staff</th>
                <th className="p-2.5">Module</th>
                <th className="p-2.5">Action</th>
                <th className="p-2.5">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {auditLogs.slice(0, 20).map((log) => (
                <tr key={log.id}>
                  <td className="p-2.5 font-mono-num whitespace-nowrap">
                    {new Date(log.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </td>
                  <td className="p-2.5 font-semibold">{log.actorName}</td>
                  <td className="p-2.5">{log.module}</td>
                  <td className="p-2.5">{log.action}</td>
                  <td className="p-2.5 text-slate-500">{log.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
