import React, { useMemo, useState } from 'react';
import { Lock, Printer, Search } from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { formatMoney } from '../../types/pos';

export const ViewPrintScreen: React.FC = () => {
  const { state, currentStaff, viewPrintUnlocked, unlockViewPrint, setReceiptOrder, navigate } = usePOS();
  const { settings, orders } = state;
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const authorized =
    viewPrintUnlocked ||
    currentStaff?.role === 'admin' ||
    currentStaff?.role === 'manager' ||
    currentStaff?.role === 'view_print';

  const filtered = useMemo(() => {
    return orders.filter((o) => {
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        (o.tableNumber || '').toLowerCase().includes(q) ||
        o.waiterName.toLowerCase().includes(q)
      );
    });
  }, [orders, search]);

  if (!authorized) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await unlockViewPrint(pin);
            if (!ok) setError('Invalid View & Print PIN.');
          }}
          className="w-full max-w-sm rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-6 space-y-4 shadow-xl"
        >
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl btn-pos-gradient flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display font-bold text-lg">View & Print Terminal</h2>
              <p className="text-xs text-slate-500">Enter terminal PIN (read-only access)</p>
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
            Unlock Terminal
          </button>
          <button type="button" onClick={() => navigate('login')} className="w-full text-xs text-slate-500 hover:underline cursor-pointer">
            Back to Staff Login
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="flex-1 max-w-[1400px] w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">View & Print Orders Terminal</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Read-only mode · Search and print receipts without financial modifications
          </p>
        </div>
        <div className="relative min-w-[260px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order #, table, waiter..."
            className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] text-sm"
          />
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 text-left">
              <th className="p-4">Order #</th>
              <th className="p-4">Type / Table</th>
              <th className="p-4">Waiter</th>
              <th className="p-4">Items</th>
              <th className="p-4">Status</th>
              <th className="p-4 text-right">Total</th>
              <th className="p-4 text-right">Print</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {filtered.map((ord) => (
              <tr key={ord.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="p-4 font-mono-num font-bold">{ord.orderNumber}</td>
                <td className="p-4">{ord.tableNumber || ord.orderType.toUpperCase()}</td>
                <td className="p-4">{ord.waiterName}</td>
                <td className="p-4">{ord.items.map((i) => `${i.qty}x ${i.name}`).join(', ')}</td>
                <td className="p-4 capitalize font-semibold">{ord.status.replace('_', ' ')}</td>
                <td className="p-4 text-right font-mono-num font-bold">
                  {formatMoney(ord.total, settings.currency, settings.exchangeRate)}
                </td>
                <td className="p-4 text-right">
                  <button
                    type="button"
                    onClick={() => setReceiptOrder(ord)}
                    className="btn-pos-gradient px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print</span>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
