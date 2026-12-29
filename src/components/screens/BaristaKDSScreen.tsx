import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Coffee,
  Flame,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { formatElapsed } from '../../types/pos';

export const BaristaKDSScreen: React.FC = () => {
  const { state, updateOrderItemStatus, updateStationStatus, updateSettings } = usePOS();
  const { settings, orders } = state;
  const [filter, setFilter] = useState<'all' | 'pending' | 'in_progress' | 'ready'>('all');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setTick((x) => x + 1), 15000);
    return () => clearInterval(id);
  }, []);

  const beverageOrders = useMemo(() => {
    return orders
      .filter((o) => !['paid', 'cancelled', 'refunded', 'served'].includes(o.status))
      .filter((o) => o.items.some((i) => i.station === 'barista'))
      .filter((o) => {
        if (filter === 'all') return o.baristaStatus !== 'completed';
        return o.baristaStatus === filter;
      })
      .sort((a, b) => {
        const aHigh = a.isExtraOrder || a.priority === 'high' ? 1 : 0;
        const bHigh = b.isExtraOrder || b.priority === 'high' ? 1 : 0;
        if (aHigh !== bHigh) return bHigh - aHigh;
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      });
  }, [orders, filter]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  return (
    <div className="flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-6 py-5 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-500 flex items-center justify-center">
            <Coffee className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold">Barista Display System</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Beverage-only queue · {beverageOrders.length} active drink tickets
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/80 dark:bg-slate-800/80">
            {(['all', 'pending', 'in_progress', 'ready'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize cursor-pointer ${
                  filter === st
                    ? 'bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {st.replace('_', ' ')}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => updateSettings({ soundAlerts: !settings.soundAlerts })}
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] cursor-pointer"
          >
            {settings.soundAlerts ? <Volume2 className="w-4 h-4 text-emerald-500" /> : <VolumeX className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {beverageOrders.length === 0 ? (
          <div className="col-span-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-12 text-center text-sm text-slate-500">
            All beverage orders are caught up.
          </div>
        ) : (
          beverageOrders.map((ord) => {
            const isExtra = Boolean(ord.isExtraOrder || ord.priority === 'high');
            const drinks = ord.items.filter((i) => i.station === 'barista');
            return (
              <div
                key={ord.id}
                className={`rounded-2xl border-2 overflow-hidden flex flex-col justify-between ${
                  isExtra
                    ? 'border-rose-500 bg-rose-50/45 dark:bg-rose-950/25 shadow-[0_10px_28px_-12px_rgba(225,29,72,0.45)]'
                    : ord.baristaStatus === 'ready'
                    ? 'border-emerald-500 bg-emerald-50/25 dark:bg-emerald-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35]'
                }`}
              >
                {isExtra && (
                  <div className="bg-gradient-to-r from-rose-600 via-orange-600 to-rose-600 text-white px-4 py-2 flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wide">
                    <span className="inline-flex items-center gap-1.5">
                      <Flame className="w-3.5 h-3.5" />
                      <span>EXTRA ORDER · HIGH PRIORITY</span>
                    </span>
                    {ord.parentOrderNumber && (
                      <span className="font-mono-num">For {ord.parentOrderNumber}</span>
                    )}
                  </div>
                )}
                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                      <div>
                        <div className="font-display font-bold text-lg flex items-center gap-2 flex-wrap">
                          <span className="font-mono-num">{ord.orderNumber}</span>
                          <span className="text-sm text-rose-500">{ord.tableNumber || ord.orderType.toUpperCase()}</span>
                        </div>
                        <div className="text-xs text-slate-500">
                          {ord.waiterName} · {new Date(ord.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </div>
                      <div className="font-mono-num text-xs font-bold flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        <span>{formatElapsed(ord.createdAt)}</span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      {drinks.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() =>
                            updateOrderItemStatus(ord.id, d.id, d.itemStatus === 'ready' ? 'pending' : 'ready')
                          }
                          className={`w-full text-left p-3 rounded-xl border flex items-center justify-between gap-2 cursor-pointer ${
                            d.itemStatus === 'ready'
                              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 line-through opacity-75'
                              : isExtra
                              ? 'border-rose-200 dark:border-rose-900 bg-white dark:bg-slate-900/70'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60'
                          }`}
                        >
                          <div>
                            <div className="text-sm font-bold">
                              {d.qty}x {d.name}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {d.variantName || 'Standard'}
                              {d.modifiers.length > 0 ? ` · +${d.modifiers.join(', ')}` : ''}
                            </div>
                            {d.notes && (
                              <div className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                                {d.notes}
                              </div>
                            )}
                          </div>
                          <div
                            className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                              d.itemStatus === 'ready'
                                ? 'bg-emerald-600 text-white'
                                : 'border border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            {d.itemStatus === 'ready' && <Check className="w-3.5 h-3.5" />}
                          </div>
                        </button>
                      ))}
                    </div>

                    {ord.notes && (
                      <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-700 dark:text-amber-300 font-medium">
                        Note: {ord.notes}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => updateStationStatus(ord.id, 'barista', 'in_progress')}
                      className="py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-[11px] font-bold cursor-pointer"
                    >
                      Preparing
                    </button>
                    <button
                      type="button"
                      onClick={() => updateStationStatus(ord.id, 'barista', 'ready')}
                      className={`py-2.5 rounded-xl text-[11px] font-bold cursor-pointer ${
                        isExtra ? 'bg-rose-600 hover:bg-rose-700 text-white' : 'btn-pos-gradient'
                      }`}
                    >
                      Ready
                    </button>
                    <button
                      type="button"
                      onClick={() => updateStationStatus(ord.id, 'barista', 'completed')}
                      className="py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Done</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
