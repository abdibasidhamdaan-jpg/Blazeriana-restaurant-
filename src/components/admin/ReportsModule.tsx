import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, Printer } from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { formatMoney } from '../../types/pos';
import { computeCustomerCreditSummary } from '../../lib/creditReports';

type ReportTab = 'pos' | 'kitchen' | 'barista' | 'cashier' | 'waiter' | 'inventory' | 'expenses' | 'debts';
type Period = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom';

const PIE_COLORS = ['#2563EB', '#7C3AED', '#10B981', '#F59E0B', '#EC4899', '#06B6D4'];

export const ReportsModule: React.FC<{ onOpenCreditReports?: () => void }> = ({
  onOpenCreditReports,
}) => {
  const { state, exportCsvBackup } = usePOS();
  const { settings, orders, inventory, expenses, customers, shifts } = state;

  const [tab, setTab] = useState<ReportTab>('pos');
  const [period, setPeriod] = useState<Period>('monthly');
  const [dateFrom, setDateFrom] = useState(() => new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  const [dateTo, setDateTo] = useState(() => new Date().toISOString().slice(0, 10));

  const filteredOrders = useMemo(() => {
    const now = Date.now();
    return orders.filter((o) => {
      const ts = new Date(o.createdAt).getTime();
      if (period === 'daily') return now - ts <= 86400000;
      if (period === 'weekly') return now - ts <= 7 * 86400000;
      if (period === 'monthly') return now - ts <= 30 * 86400000;
      if (period === 'yearly') return now - ts <= 365 * 86400000;
      const d = o.createdAt.slice(0, 10);
      return d >= dateFrom && d <= dateTo;
    });
  }, [orders, period, dateFrom, dateTo]);

  const paidOrders = useMemo(() => filteredOrders.filter((o) => o.status === 'paid'), [filteredOrders]);

  const stats = useMemo(() => {
    const totalRevenue = paidOrders.reduce((s, o) => s + o.total, 0);
    const discounts = paidOrders.reduce((s, o) => s + o.discount, 0);
    const itemsSold = paidOrders.reduce((s, o) => s + o.items.reduce((a, b) => a + b.qty, 0), 0);
    const avgOrder = paidOrders.length > 0 ? totalRevenue / paidOrders.length : 0;
    return { totalRevenue, discounts, itemsSold, avgOrder, count: paidOrders.length };
  }, [paidOrders]);

  const paymentBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    paidOrders.forEach((o) => {
      const m = (o.paymentMethod || 'cash').toUpperCase();
      map.set(m, Number(((map.get(m) || 0) + o.total).toFixed(2)));
    });
    return Array.from(map.entries()).map(([name, value]) => ({ name, value }));
  }, [paidOrders]);

  const waiterBreakdown = useMemo(() => {
    const map = new Map<string, { name: string; orders: number; revenue: number }>();
    paidOrders.forEach((o) => {
      const cur = map.get(o.waiterName) || { name: o.waiterName, orders: 0, revenue: 0 };
      cur.orders += 1;
      cur.revenue = Number((cur.revenue + o.total).toFixed(2));
      map.set(o.waiterName, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  }, [paidOrders]);

  const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);
  const totalDebt = customers.reduce((s, c) => s + c.balance, 0);

  return (
    <div className="space-y-6">
      {/* Header + Period Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/80 dark:bg-slate-800/80 overflow-x-auto">
          {(['daily', 'weekly', 'monthly', 'yearly', 'custom'] as Period[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize whitespace-nowrap cursor-pointer ${
                period === p ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {p}
            </button>
          ))}
        </div>

        {period === 'custom' && (
          <div className="flex items-center gap-2 text-xs">
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
            <span>to</span>
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> PDF / Print
          </button>
          <button
            type="button"
            onClick={exportCsvBackup}
            className="btn-pos-gradient px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export Excel (CSV)
          </button>
        </div>
      </div>

      {/* Report KPIs */}
      <div className="print-area space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-6 gap-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-4">
            <div className="text-xs text-slate-500">Revenue (USD)</div>
            <div className="font-mono-num text-xl font-bold text-blue-600 dark:text-blue-400 mt-1">
              {formatMoney(stats.totalRevenue, 'USD', settings.exchangeRate)}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-4">
            <div className="text-xs text-slate-500">Revenue (SLSH)</div>
            <div className="font-mono-num text-lg font-bold mt-1">
              {formatMoney(stats.totalRevenue, 'SLSH', settings.exchangeRate)}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-4">
            <div className="text-xs text-slate-500">Completed Orders</div>
            <div className="font-mono-num text-xl font-bold mt-1">{stats.count}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-4">
            <div className="text-xs text-slate-500">Average Order</div>
            <div className="font-mono-num text-xl font-bold mt-1">
              {formatMoney(stats.avgOrder, settings.currency, settings.exchangeRate)}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-4">
            <div className="text-xs text-slate-500">Items Sold</div>
            <div className="font-mono-num text-xl font-bold mt-1">{stats.itemsSold}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-4">
            <div className="text-xs text-slate-500">Discounts Given</div>
            <div className="font-mono-num text-xl font-bold text-amber-500 mt-1">
              {formatMoney(stats.discounts, settings.currency, settings.exchangeRate)}
            </div>
          </div>
        </div>

        {/* Sub-report tabs */}
        <div className="flex items-center gap-2 flex-wrap no-print">
          {([
            ['pos', 'POS Sales'],
            ['kitchen', 'Kitchen'],
            ['barista', 'Barista'],
            ['cashier', 'Cashier Shifts'],
            ['waiter', 'Waiter Sales'],
            ['inventory', 'Inventory'],
            ['expenses', 'Expenses'],
            ['debts', 'Customer Debts'],
          ] as [ReportTab, string][]).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                tab === id
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'pos' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-4">
              <h3 className="font-display font-bold text-base">Payment Method Breakdown</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={paymentBreakdown} dataKey="value" nameKey="name" innerRadius={55} outerRadius={88} paddingAngle={3}>
                      {paymentBreakdown.map((_, idx) => (
                        <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val) => formatMoney(Number(val), settings.currency, settings.exchangeRate)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex flex-wrap justify-center gap-3 text-xs">
                {paymentBreakdown.map((p, i) => (
                  <span key={p.name} className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                    <span className="font-semibold">{p.name}:</span>
                    <span className="font-mono-num">{formatMoney(p.value, settings.currency, settings.exchangeRate)}</span>
                  </span>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-4">
              <h3 className="font-display font-bold text-base">Revenue by Waiter</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={waiterBreakdown}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(val) => formatMoney(Number(val), settings.currency, settings.exchangeRate)} />
                    <Bar dataKey="revenue" fill="#4F46E5" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {(tab === 'kitchen' || tab === 'barista') && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                  <th className="p-3.5">Order</th>
                  <th className="p-3.5">Station Items</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5 text-right">Station Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredOrders
                  .filter((o) => o.items.some((i) => i.station === tab))
                  .map((o) => {
                    const items = o.items.filter((i) => i.station === tab);
                    const sum = items.reduce((s, i) => s + i.unitPrice * i.qty, 0);
                    return (
                      <tr key={o.id}>
                        <td className="p-3.5 font-mono-num font-bold">{o.orderNumber}</td>
                        <td className="p-3.5">{items.map((i) => `${i.qty}x ${i.name}`).join(', ')}</td>
                        <td className="p-3.5 capitalize">{tab === 'kitchen' ? o.kitchenStatus : o.baristaStatus}</td>
                        <td className="p-3.5 text-right font-mono-num font-bold">{formatMoney(sum, settings.currency, settings.exchangeRate)}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'cashier' && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                  <th className="p-3.5">Cashier</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5 text-right">Opening</th>
                  <th className="p-3.5 text-right">Sales</th>
                  <th className="p-3.5 text-right">Cash</th>
                  <th className="p-3.5 text-right">Zaad+eDahab</th>
                  <th className="p-3.5 text-right">Diff</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {shifts.map((s) => (
                  <tr key={s.id}>
                    <td className="p-3.5 font-semibold">{s.cashierName}</td>
                    <td className="p-3.5 uppercase">{s.status}</td>
                    <td className="p-3.5 text-right font-mono-num">{formatMoney(s.openingBalance, settings.currency, settings.exchangeRate)}</td>
                    <td className="p-3.5 text-right font-mono-num font-bold">{formatMoney(s.totalSales, settings.currency, settings.exchangeRate)}</td>
                    <td className="p-3.5 text-right font-mono-num">{formatMoney(s.cashCollections, settings.currency, settings.exchangeRate)}</td>
                    <td className="p-3.5 text-right font-mono-num">{formatMoney(s.zaadCollections + s.edahabCollections, settings.currency, settings.exchangeRate)}</td>
                    <td className="p-3.5 text-right font-mono-num">{formatMoney(s.cashDifference || 0, settings.currency, settings.exchangeRate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'waiter' && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                  <th className="p-3.5">Waiter</th>
                  <th className="p-3.5 text-right">Orders Settled</th>
                  <th className="p-3.5 text-right">Total Sales</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {waiterBreakdown.map((w) => (
                  <tr key={w.name}>
                    <td className="p-3.5 font-semibold">{w.name}</td>
                    <td className="p-3.5 text-right font-mono-num">{w.orders}</td>
                    <td className="p-3.5 text-right font-mono-num font-bold">{formatMoney(w.revenue, settings.currency, settings.exchangeRate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'inventory' && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                  <th className="p-3.5">Ingredient</th>
                  <th className="p-3.5 text-right">On Hand</th>
                  <th className="p-3.5 text-right">Min Alert</th>
                  <th className="p-3.5 text-right">Wastage</th>
                  <th className="p-3.5 text-right">Stock Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {inventory.map((i) => (
                  <tr key={i.id}>
                    <td className="p-3.5 font-semibold">{i.name}</td>
                    <td className={`p-3.5 text-right font-mono-num font-bold ${i.quantity <= i.minAlert ? 'text-rose-500' : ''}`}>
                      {i.quantity} {i.unit}
                    </td>
                    <td className="p-3.5 text-right font-mono-num">{i.minAlert} {i.unit}</td>
                    <td className="p-3.5 text-right font-mono-num">{i.wastageTotal} {i.unit}</td>
                    <td className="p-3.5 text-right font-mono-num font-bold">
                      {formatMoney(i.quantity * i.costPerUnit, settings.currency, settings.exchangeRate)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'expenses' && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="font-display font-bold">Total Expenses</h3>
              <span className="font-mono-num font-bold text-rose-500">
                {formatMoney(totalExpenses, settings.currency, settings.exchangeRate)}
              </span>
            </div>
            <div className="text-xs text-slate-500">
              Net Operating Profit (Revenue − Expenses):{' '}
              <strong className="font-mono-num text-emerald-500">
                {formatMoney(stats.totalRevenue - totalExpenses, settings.currency, settings.exchangeRate)}
              </strong>
            </div>
          </div>
        )}

        {tab === 'debts' && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-x-auto">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-sm font-bold">
              <span>Total Outstanding Credit</span>
              <div className="flex items-center gap-3">
                <span className="font-mono-num text-amber-500">{formatMoney(totalDebt, settings.currency, settings.exchangeRate)}</span>
                {onOpenCreditReports && (
                  <button
                    type="button"
                    onClick={onOpenCreditReports}
                    className="btn-pos-gradient px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer no-print"
                  >
                    Full Credit Statements
                  </button>
                )}
              </div>
            </div>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                  <th className="p-3.5">Customer</th>
                  <th className="p-3.5">Phone</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5 text-right">Original Credit</th>
                  <th className="p-3.5 text-right">Paid</th>
                  <th className="p-3.5 text-right">Balance</th>
                  <th className="p-3.5 text-right">Limit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {customers.map((c) => {
                  const s = computeCustomerCreditSummary(c, orders);
                  return (
                    <tr key={c.id}>
                      <td className="p-3.5 font-semibold">{c.name}</td>
                      <td className="p-3.5">{c.phone}</td>
                      <td className="p-3.5 capitalize font-semibold">{s.status === 'partial' ? 'Partially Paid' : s.status}</td>
                      <td className="p-3.5 text-right font-mono-num">{formatMoney(s.originalCredit, settings.currency, settings.exchangeRate)}</td>
                      <td className="p-3.5 text-right font-mono-num text-emerald-600 dark:text-emerald-400">{formatMoney(s.totalPaid, settings.currency, settings.exchangeRate)}</td>
                      <td className="p-3.5 text-right font-mono-num font-bold text-amber-500">{formatMoney(s.remainingBalance, settings.currency, settings.exchangeRate)}</td>
                      <td className="p-3.5 text-right font-mono-num">{formatMoney(c.creditLimit, settings.currency, settings.exchangeRate)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
