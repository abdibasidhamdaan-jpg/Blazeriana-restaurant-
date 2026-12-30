import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Flame,
  Lock,
  Printer,
  RotateCcw,
  Unlock,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { formatMoney, Order } from '../../types/pos';
import { PaymentModal } from '../common/PaymentModal';
import { CustomerCreditReportsScreen } from './CustomerCreditReportsScreen';

export const CashierTerminalScreen: React.FC = () => {
  const {
    state,
    currentStaff,
    openShift,
    openCashierShift,
    closeCashierShift,
    refundOrder,
    setReceiptOrder,
    setActiveIssuedReceipt,
    issueReceipt,
    showToast,
  } = usePOS();
  const { settings, orders, shifts, issuedReceipts, businessRules, appVersion } = state;

  const [tab, setTab] = useState<'incoming' | 'bills' | 'paid' | 'waiters' | 'shifts' | 'credit'>('incoming');
  const [openingCash, setOpeningCash] = useState('250');
  const [closingCashModal, setClosingCashModal] = useState(false);
  const [actualCashInput, setActualCashInput] = useState('');
  const [payOrder, setPayOrder] = useState<Order | null>(null);
  const [refundTarget, setRefundTarget] = useState<Order | null>(null);
  const [refundReason, setRefundReason] = useState('');

  const incomingOrders = useMemo(
    () => orders.filter((o) => !['paid', 'cancelled', 'refunded'].includes(o.status)),
    [orders]
  );
  const paidOrders = useMemo(
    () => orders.filter((o) => o.status === 'paid' || o.status === 'refunded'),
    [orders]
  );
  const preliminaryBills = useMemo(
    () => issuedReceipts.filter((r) => Boolean(r.isPreliminary || r.billType === 'preliminary')),
    [issuedReceipts]
  );

  const waiterSales = useMemo(() => {
    const map = new Map<string, { name: string; count: number; total: number }>();
    orders
      .filter((o) => o.status === 'paid')
      .forEach((o) => {
        const cur = map.get(o.waiterId) || { name: o.waiterName, count: 0, total: 0 };
        cur.count += 1;
        cur.total += o.total;
        map.set(o.waiterId, cur);
      });
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [orders]);

  const openPaymentModal = (ord: Order) => {
    setPayOrder(ord);
  };

  const handleCloseShift = () => {
    const actual = Number(actualCashInput);
    if (isNaN(actual) || actual < 0) {
      showToast('Enter a valid actual cash amount.', 'error');
      return;
    }
    const res = closeCashierShift(actual);
    if (!res.ok) showToast(res.error || 'Could not close shift', 'error');
    else {
      setClosingCashModal(false);
      setActualCashInput('');
      setTab('shifts');
    }
  };

  return (
    <div className="flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Shift Banner */}
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            {openShift ? (
              <Unlock className="w-5 h-5 text-emerald-500" />
            ) : (
              <Lock className="w-5 h-5 text-amber-500" />
            )}
            <h1 className="font-display text-2xl font-bold">Cashier Terminal</h1>
          </div>
          {openShift ? (
            <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-3 gap-y-1">
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Shift Open</span>
              <span>Cashier: {openShift.cashierName}</span>
              <span>Opened: {new Date(openShift.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              <span>Opening Float: <strong className="font-mono-num">{formatMoney(openShift.openingBalance, settings.currency, settings.exchangeRate)}</strong></span>
              <span>Expected Cash: <strong className="font-mono-num">{formatMoney(openShift.expectedCash, settings.currency, settings.exchangeRate)}</strong></span>
            </div>
          ) : (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              No active cashier shift. Waiters cannot send orders to Kitchen or Barista until a shift is opened.
            </p>
          )}
          <p className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-2 gap-y-0.5">
            <span className="font-semibold text-blue-600 dark:text-blue-400">Live v{appVersion}</span>
            <span>· Tax {settings.taxRate}% ({businessRules.taxCalculationMode})</span>
            <span>· Round ${businessRules.roundingStep.toFixed(2)}</span>
            {businessRules.serviceChargeRate > 0 && (
              <span>· Service {businessRules.serviceChargeRate}% ({businessRules.serviceChargeAppliesTo})</span>
            )}
            <span>· Max Disc {businessRules.maxCashierDiscountPercent}%</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {openShift ? (
            <>
              <div className="grid grid-cols-3 gap-4 px-4 py-2 rounded-2xl bg-slate-100 dark:bg-slate-900/70 text-xs">
                <div>
                  <div className="text-slate-500">Sales</div>
                  <div className="font-mono-num font-bold text-sm">
                    {formatMoney(openShift.totalSales, settings.currency, settings.exchangeRate)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Cash</div>
                  <div className="font-mono-num font-bold text-sm">
                    {formatMoney(openShift.cashCollections, settings.currency, settings.exchangeRate)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Zaad / eDahab</div>
                  <div className="font-mono-num font-bold text-sm">
                    {formatMoney(openShift.zaadCollections + openShift.edahabCollections, settings.currency, settings.exchangeRate)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActualCashInput(openShift.expectedCash.toFixed(2));
                  setClosingCashModal(true);
                }}
                className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Close Shift & Report
              </button>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <input
                type="number"
                value={openingCash}
                onChange={(e) => setOpeningCash(e.target.value)}
                placeholder="Opening cash"
                className="w-32 px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  const res = openCashierShift(Number(openingCash) || 0);
                  if (!res.ok) showToast(res.error || 'Cannot open shift', 'error');
                }}
                className="btn-pos-gradient px-5 py-2.5 rounded-xl text-sm font-bold cursor-pointer"
              >
                Open Cashier Shift
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 flex-wrap">
        {([
          { id: 'incoming', label: `Incoming Orders (${incomingOrders.length})` },
          { id: 'bills', label: `Preliminary Bills (${preliminaryBills.length})` },
          { id: 'paid', label: `Paid & Refunds (${paidOrders.length})` },
          { id: 'waiters', label: 'Waiter Sales' },
          { id: 'shifts', label: 'Shift Reports' },
          { id: 'credit', label: `Customer Credit (${state.customers.filter((c) => c.balance > 0).length})` },
        ] as const).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
              tab === item.id
                ? 'border-blue-600 bg-blue-600 text-white'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] text-slate-700 dark:text-slate-300'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {tab === 'incoming' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {incomingOrders.length === 0 ? (
            <div className="col-span-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-12 text-center text-sm text-slate-500">
              No unpaid orders waiting right now.
            </div>
          ) : (
            incomingOrders.map((ord) => {
              const isExtra = Boolean(ord.isExtraOrder);
              const remaining = Math.max(0, ord.total - ord.paidAmount);
              return (
                <div
                  key={ord.id}
                  className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 ${
                    isExtra
                      ? 'border-rose-400 dark:border-rose-700 bg-rose-50/35 dark:bg-rose-950/20'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35]'
                  }`}
                >
                  <div className="space-y-2.5">
                    {isExtra && (
                      <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-rose-600 dark:text-rose-400">
                        <Flame className="w-3.5 h-3.5" />
                        <span>EXTRA ORDER · HIGH PRIORITY</span>
                        {ord.parentOrderNumber && (
                          <span className="font-mono-num text-slate-500 dark:text-slate-400 normal-case font-semibold">
                            (For {ord.parentOrderNumber})
                          </span>
                        )}
                      </div>
                    )}
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="font-display font-bold text-lg font-mono-num">{ord.orderNumber}</div>
                        <div className="text-xs text-slate-500">
                          {ord.tableNumber || ord.orderType.toUpperCase()} · {ord.waiterName}
                        </div>
                      </div>
                      <span className="text-xs font-semibold capitalize text-blue-600 dark:text-blue-400">
                        {ord.status.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {ord.items.map((it) => (
                        <div key={it.id} className="py-1.5 flex justify-between gap-2">
                          <span>{it.qty}x {it.name}</span>
                          <span className="font-mono-num">
                            {formatMoney(it.unitPrice * it.qty, settings.currency, settings.exchangeRate)}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex justify-between text-sm font-bold">
                      <span>Balance Due</span>
                      <span className="font-mono-num text-blue-600 dark:text-blue-400">
                        {formatMoney(remaining, settings.currency, settings.exchangeRate)}
                      </span>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const relatedOrders = ord.tableId
                          ? incomingOrders.filter((o) => o.tableId === ord.tableId)
                          : [ord];
                        const cust = ord.customerId
                          ? state.customers.find((c) => c.id === ord.customerId) || null
                          : null;
                        const tb = ord.tableId
                          ? state.tables.find((t) => t.id === ord.tableId) || null
                          : null;
                        issueReceipt(relatedOrders.length > 0 ? relatedOrders : [ord], {
                          customer: cust,
                          table: tb,
                          billType: 'preliminary',
                          persistHistory: true,
                          openModal: true,
                          autoPrint: true,
                        });
                      }}
                      className="px-3.5 py-2.5 rounded-xl border border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" /> Print Bill
                    </button>
                    <button
                      type="button"
                      onClick={() => openPaymentModal(ord)}
                      className="flex-1 btn-pos-gradient py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <CreditCard className="w-4 h-4" /> Receive Payment
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'bills' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-x-auto">
          {preliminaryBills.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              No preliminary bills printed yet. Use <strong>Print Bill</strong> on any unpaid order or table to save a provisional bill without confirming payment.
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 text-left">
                  <th className="p-3.5">Bill #</th>
                  <th className="p-3.5">Table / Mode</th>
                  <th className="p-3.5">Customer</th>
                  <th className="p-3.5">Waiter</th>
                  <th className="p-3.5 text-right">Est. Total</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {preliminaryBills.map((bill) => (
                  <tr key={bill.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="p-3.5 font-mono-num font-bold">{bill.receiptNumber}</td>
                    <td className="p-3.5">{bill.tableNumber || bill.orderType.toUpperCase()}</td>
                    <td className="p-3.5">{bill.customerName}</td>
                    <td className="p-3.5">{bill.waiterName}</td>
                    <td className="p-3.5 text-right font-mono-num font-bold">
                      {formatMoney(bill.total, settings.currency, settings.exchangeRate)}
                    </td>
                    <td className="p-3.5">
                      <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold uppercase whitespace-nowrap">
                        Payment Pending
                      </span>
                    </td>
                    <td className="p-3.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setActiveIssuedReceipt(bill)}
                        className="text-amber-700 dark:text-amber-300 font-bold hover:underline cursor-pointer"
                      >
                        View / Reprint
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'paid' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 text-left">
                <th className="p-3.5">Order</th>
                <th className="p-3.5">Table / Type</th>
                <th className="p-3.5">Waiter</th>
                <th className="p-3.5">Method</th>
                <th className="p-3.5 text-right">Total</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {paidOrders.map((ord) => (
                <tr key={ord.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="p-3.5 font-mono-num font-bold">
                    {ord.orderNumber}
                    {ord.isExtraOrder && (
                      <span className="ml-1.5 text-[10px] font-bold uppercase text-rose-600 dark:text-rose-400">
                        EXTRA
                      </span>
                    )}
                  </td>
                  <td className="p-3.5">{ord.tableNumber || ord.orderType.toUpperCase()}</td>
                  <td className="p-3.5">{ord.waiterName}</td>
                  <td className="p-3.5 uppercase font-medium">{ord.paymentMethod || '—'}</td>
                  <td className="p-3.5 text-right font-mono-num font-bold">
                    {formatMoney(ord.total, settings.currency, settings.exchangeRate)}
                  </td>
                  <td className="p-3.5 capitalize font-semibold">
                    {ord.status === 'refunded' ? (
                      <span className="text-rose-500">Refunded</span>
                    ) : (
                      <span className="text-emerald-600 dark:text-emerald-400">Paid</span>
                    )}
                  </td>
                  <td className="p-3.5 text-right space-x-2 whitespace-nowrap">
                    <button
                      onClick={() => setReceiptOrder(ord)}
                      className="text-blue-600 dark:text-blue-400 font-semibold hover:underline cursor-pointer"
                    >
                      Receipt
                    </button>
                    {ord.status === 'paid' && currentStaff?.permissions.canRefund && (
                      <button
                        onClick={() => {
                          setRefundTarget(ord);
                          setRefundReason('');
                        }}
                        className="text-rose-600 dark:text-rose-400 font-semibold hover:underline cursor-pointer"
                      >
                        Refund
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'waiters' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {waiterSales.map((w) => (
            <div
              key={w.name}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 flex items-center justify-between"
            >
              <div>
                <div className="font-display font-bold text-base">{w.name}</div>
                <div className="text-xs text-slate-500">{w.count} settled orders</div>
              </div>
              <div className="font-mono-num text-xl font-bold text-blue-600 dark:text-blue-400">
                {formatMoney(w.total, settings.currency, settings.exchangeRate)}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'shifts' && (
        <div className="space-y-4">
          {shifts.map((s) => (
            <div
              key={s.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-bold text-lg">
                    Shift · {s.cashierName}
                  </h3>
                  <div className="text-xs text-slate-500">
                    Opened {new Date(s.openedAt).toLocaleString()}
                    {s.closedAt ? ` · Closed ${new Date(s.closedAt).toLocaleString()}` : ''}
                  </div>
                </div>
                <span className={`text-xs font-bold uppercase ${s.status === 'open' ? 'text-emerald-500' : 'text-slate-400'}`}>
                  {s.status}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
                {[
                  ['Opening Balance', s.openingBalance],
                  ['Total Sales', s.totalSales],
                  ['Cash', s.cashCollections],
                  ['Card', s.cardCollections],
                  ['Zaad', s.zaadCollections],
                  ['eDahab', s.edahabCollections],
                  ['Mobile Money', s.mobileCollections],
                  ['Credit', s.creditCollections],
                  ['Discounts', s.discountsTotal],
                  ['Refunds', s.refundsTotal],
                  ['Expected Cash', s.expectedCash],
                  ['Actual Cash', s.actualCash ?? 0],
                ].map(([label, val]) => (
                  <div key={label as string} className="rounded-xl bg-slate-100 dark:bg-slate-900/70 p-3">
                    <div className="text-slate-500">{label}</div>
                    <div className="font-mono-num font-bold text-sm mt-0.5">
                      {formatMoney(Number(val), settings.currency, settings.exchangeRate)}
                    </div>
                  </div>
                ))}
              </div>
              {s.status === 'closed' && (
                <div className="text-xs font-semibold flex items-center gap-4">
                  <span>Cash Difference: <strong className="font-mono-num">{formatMoney(s.cashDifference || 0, settings.currency, settings.exchangeRate)}</strong></span>
                  <span>Closing Balance: <strong className="font-mono-num">{formatMoney(s.closingBalance || 0, settings.currency, settings.exchangeRate)}</strong></span>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === 'credit' && (
        <CustomerCreditReportsScreen />
      )}

      {/* Payment & Quick New Customer Modal */}
      {payOrder && (
        <PaymentModal
          orders={[payOrder]}
          table={
            payOrder.tableId
              ? state.tables.find((t) => t.id === payOrder.tableId) || null
              : null
          }
          onClose={() => setPayOrder(null)}
        />
      )}

      {/* Close Shift Modal */}
      {closingCashModal && openShift && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] p-6 space-y-4 shadow-2xl">
            <h3 className="font-display font-bold text-lg">Close Cashier Shift</h3>
            <div className="rounded-xl bg-slate-100 dark:bg-slate-900 p-4 text-xs space-y-1.5">
              <div className="flex justify-between"><span>Opening Balance</span><span className="font-mono-num font-bold">{formatMoney(openShift.openingBalance, settings.currency, settings.exchangeRate)}</span></div>
              <div className="flex justify-between"><span>Expected Cash</span><span className="font-mono-num font-bold">{formatMoney(openShift.expectedCash, settings.currency, settings.exchangeRate)}</span></div>
              <div className="flex justify-between"><span>Total Sales</span><span className="font-mono-num font-bold">{formatMoney(openShift.totalSales, settings.currency, settings.exchangeRate)}</span></div>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="font-medium text-slate-500">Actual Cash Counted (USD)</span>
              <input
                type="number"
                step="0.01"
                value={actualCashInput}
                onChange={(e) => setActualCashInput(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num text-base font-bold"
              />
            </label>
            <div className="flex gap-3">
              <button onClick={() => setClosingCashModal(false)} className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm cursor-pointer">Cancel</button>
              <button onClick={handleCloseShift} className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-bold cursor-pointer">Close Shift</button>
            </div>
          </div>
        </div>
      )}

      {/* Refund Authorization Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2 text-rose-500">
              <RotateCcw className="w-5 h-5" />
              <h3 className="font-display font-bold text-lg">Refund {refundTarget.orderNumber}</h3>
            </div>
            <input
              type="text"
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="Reason for refund (required)..."
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
            />
            <div className="flex gap-3">
              <button onClick={() => setRefundTarget(null)} className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm cursor-pointer">Cancel</button>
              <button
                onClick={() => {
                  if (!refundReason.trim()) return;
                  const res = refundOrder(refundTarget.id, refundReason);
                  if (!res.ok) showToast(res.error || 'Refund failed', 'error');
                  else setRefundTarget(null);
                }}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-bold cursor-pointer"
              >
                Authorize Refund
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
