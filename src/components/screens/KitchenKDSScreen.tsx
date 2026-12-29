import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Flame,
  Maximize2,
  Minimize2,
  Search,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { t } from '../../lib/i18n';
import { formatElapsed, Station } from '../../types/pos';

export const KitchenKDSScreen: React.FC = () => {
  const { state, updateOrderItemStatus, updateStationStatus, markOrderServed, updateSettings } = usePOS();
  const { settings, orders } = state;

  const [tab, setTab] = useState<'all' | 'extra' | 'kitchen' | 'barista' | 'bakery' | 'completed'>('kitchen');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'in_progress' | 'ready'>('all');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setTick((x) => x + 1), 15000);
    return () => clearInterval(id);
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const activeExtraCount = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.isExtraOrder &&
          !['paid', 'cancelled', 'refunded', 'served'].includes(o.status)
      ).length,
    [orders]
  );

  const filteredOrders = useMemo(() => {
    return orders
      .filter((o) => o.status !== 'cancelled' && o.status !== 'refunded')
      .filter((o) => {
        if (tab === 'completed') return o.status === 'paid' || o.status === 'served';
        if (o.status === 'paid' || o.status === 'served') return false;
        if (tab === 'extra') return Boolean(o.isExtraOrder);
        if (tab === 'kitchen') return o.items.some((i) => i.station === 'kitchen');
        if (tab === 'barista') return o.items.some((i) => i.station === 'barista');
        if (tab === 'bakery') return o.items.some((i) => i.station === 'bakery');
        return true;
      })
      .filter((o) => {
        if (statusFilter === 'all' || tab === 'completed') return true;
        return o.status === statusFilter;
      })
      .filter((o) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          o.orderNumber.toLowerCase().includes(q) ||
          (o.parentOrderNumber || '').toLowerCase().includes(q) ||
          (o.tableNumber || '').toLowerCase().includes(q) ||
          o.waiterName.toLowerCase().includes(q) ||
          (o.isExtraOrder && 'extra'.includes(q))
        );
      })
      // Always prioritize HIGH PRIORITY EXTRA ORDERS at the top of the queue
      .sort((a, b) => {
        if (tab !== 'completed') {
          const aHigh = a.isExtraOrder || a.priority === 'high' ? 1 : 0;
          const bHigh = b.isExtraOrder || b.priority === 'high' ? 1 : 0;
          if (aHigh !== bHigh) return bHigh - aHigh;
        }
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      });
  }, [orders, tab, search, statusFilter]);

  return (
    <div className="flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-6 py-5 space-y-5">
      {/* Header Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center">
            <ChefHat className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="font-display text-2xl font-bold">{t(settings.language, 'kitchenKds')}</h1>
              {activeExtraCount > 0 && (
                <button
                  type="button"
                  onClick={() => setTab('extra')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold tracking-wide cursor-pointer hover:bg-rose-700"
                >
                  <Flame className="w-3.5 h-3.5" />
                  <span>{activeExtraCount} EXTRA {activeExtraCount === 1 ? 'ORDER' : 'ORDERS'} · HIGH PRIORITY</span>
                </button>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {filteredOrders.length} orders · Extra orders are pinned to the top automatically
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order, table, waiter..."
              className="pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] text-xs"
            />
          </div>

          <button
            type="button"
            onClick={() => updateSettings({ soundAlerts: !settings.soundAlerts })}
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] text-slate-600 dark:text-slate-300 cursor-pointer"
            title="Toggle sound notifications"
          >
            {settings.soundAlerts ? <Volume2 className="w-4 h-4 text-emerald-500" /> : <VolumeX className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] text-slate-600 dark:text-slate-300 cursor-pointer"
            title="Toggle fullscreen"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Tabs + Status Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/80 dark:bg-slate-800/80 overflow-x-auto">
          {([
            ['all', t(settings.language, 'allOrders')],
            ['extra', `Extra Orders (${activeExtraCount})`],
            ['kitchen', t(settings.language, 'kitchen')],
            ['barista', t(settings.language, 'barista')],
            ['bakery', t(settings.language, 'bakery')],
            ['completed', t(settings.language, 'completed')],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                tab === id
                  ? id === 'extra'
                    ? 'bg-rose-600 text-white shadow-sm'
                    : 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab !== 'completed' && (
          <div className="flex items-center gap-1.5 flex-wrap">
            {(['all', 'pending', 'in_progress', 'ready'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize border cursor-pointer ${
                  statusFilter === st
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35]'
                }`}
              >
                {st.replace('_', ' ')}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Order Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {filteredOrders.length === 0 ? (
          <div className="col-span-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-12 text-center text-sm text-slate-500">
            No orders in this queue right now.
          </div>
        ) : (
          filteredOrders.map((ord) => {
            const isExtra = Boolean(ord.isExtraOrder || ord.priority === 'high');
            const minsElapsed = Math.floor((Date.now() - new Date(ord.createdAt).getTime()) / 60000);
            const delayed = tab !== 'completed' && minsElapsed >= settings.delayedOrderMinutes;
            const visibleItems =
              tab === 'kitchen' || tab === 'barista' || tab === 'bakery'
                ? ord.items.filter((i) => i.station === tab)
                : ord.items;

            const activeStation: Station =
              tab === 'barista' || tab === 'bakery' ? tab : 'kitchen';

            return (
              <div
                key={ord.id}
                className={`rounded-2xl border-2 overflow-hidden flex flex-col justify-between transition-all ${
                  isExtra
                    ? 'border-rose-500 bg-rose-50/50 dark:bg-rose-950/25 shadow-[0_10px_28px_-12px_rgba(225,29,72,0.45)]'
                    : delayed
                    ? 'border-amber-500 bg-amber-50/35 dark:bg-amber-950/20'
                    : ord.status === 'ready'
                    ? 'border-emerald-500/70 bg-emerald-50/30 dark:bg-emerald-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35]'
                }`}
              >
                {/* Prominent EXTRA ORDER / HIGH PRIORITY banner */}
                {isExtra && (
                  <div className="bg-gradient-to-r from-rose-600 via-orange-600 to-rose-600 text-white px-4 py-2 flex items-center justify-between gap-2 text-[11px] font-bold tracking-wide uppercase">
                    <span className="inline-flex items-center gap-1.5">
                      <Flame className="w-3.5 h-3.5 shrink-0" />
                      <span>EXTRA ORDER · HIGH PRIORITY</span>
                    </span>
                    {ord.parentOrderNumber && (
                      <span className="font-mono-num opacity-95">For {ord.parentOrderNumber}</span>
                    )}
                  </div>
                )}

                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-display font-bold text-lg font-mono-num">{ord.orderNumber}</span>
                          <span
                            className={`text-xs font-bold ${
                              isExtra ? 'text-rose-700 dark:text-rose-300' : 'text-blue-600 dark:text-blue-400'
                            }`}
                          >
                            {ord.tableNumber || ord.orderType.toUpperCase()}
                          </span>
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold">{ord.waiterName}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-num">
                            {new Date(ord.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize font-semibold">{ord.status.replace('_', ' ')}</span>
                        </div>
                      </div>

                      <div
                        className={`text-right font-mono-num text-xs font-bold flex items-center gap-1 shrink-0 ${
                          delayed || isExtra
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {delayed && <AlertTriangle className="w-3.5 h-3.5" />}
                        <Clock className="w-3.5 h-3.5" />
                        <span>{formatElapsed(ord.createdAt)}</span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      {visibleItems.map((it) => (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() =>
                            updateOrderItemStatus(
                              ord.id,
                              it.id,
                              it.itemStatus === 'ready' ? 'pending' : 'ready'
                            )
                          }
                          className={`w-full text-left p-2.5 rounded-xl border flex items-start justify-between gap-2 transition-colors cursor-pointer ${
                            it.itemStatus === 'ready'
                              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 line-through opacity-75'
                              : isExtra
                              ? 'border-rose-200 dark:border-rose-900/70 bg-white dark:bg-slate-900/70 hover:border-rose-400'
                              : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-900/60 hover:border-blue-400'
                          }`}
                        >
                          <div className="space-y-0.5">
                            <div className="text-sm font-bold">
                              {it.qty}x {it.name}
                              {it.variantName ? ` (${it.variantName})` : ''}
                            </div>
                            <div className="text-[11px] text-slate-500 capitalize">
                              {it.station}
                              {it.modifiers.length > 0 ? ` · +${it.modifiers.join(', ')}` : ''}
                            </div>
                            {it.notes && (
                              <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                                Note: {it.notes}
                              </div>
                            )}
                          </div>
                          <div
                            className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                              it.itemStatus === 'ready'
                                ? 'bg-emerald-600 text-white'
                                : 'border border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            {it.itemStatus === 'ready' && <Check className="w-3.5 h-3.5" />}
                          </div>
                        </button>
                      ))}
                    </div>

                    {ord.notes && (
                      <div
                        className={`rounded-xl px-3 py-2 text-xs font-semibold ${
                          isExtra
                            ? 'bg-rose-100/80 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200'
                            : 'bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {isExtra ? 'Extra Order Note: ' : 'Order Note: '}
                        {ord.notes}
                      </div>
                    )}
                  </div>

                  {tab !== 'completed' && (
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => updateStationStatus(ord.id, activeStation, 'in_progress')}
                        className={`py-2.5 rounded-xl border text-[11px] font-bold cursor-pointer transition-colors ${
                          ord.status === 'in_progress'
                            ? 'border-amber-500 bg-amber-500 text-white'
                            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        Preparing
                      </button>
                      <button
                        type="button"
                        onClick={() => updateStationStatus(ord.id, activeStation, 'ready')}
                        className={`py-2.5 rounded-xl text-[11px] font-bold cursor-pointer transition-colors ${
                          ord.status === 'ready'
                            ? 'bg-emerald-600 text-white'
                            : isExtra
                            ? 'bg-rose-600 hover:bg-rose-700 text-white'
                            : 'btn-pos-gradient'
                        }`}
                      >
                        Ready
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          updateStationStatus(ord.id, activeStation, 'completed');
                          if (tab === 'all' || tab === 'extra') markOrderServed(ord.id);
                        }}
                        className="py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Done</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
