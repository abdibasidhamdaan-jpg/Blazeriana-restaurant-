import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  CreditCard,
  Download,
  FileDown,
  History,
  Printer,
  Receipt,
  Search,
  ShieldAlert,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { CreditStatus, Customer, formatMoney } from '../../types/pos';
import {
  buildCashierCreditActivity,
  buildWaiterCreditPerformance,
  canAccessCreditReports,
  canCollectCreditPayments,
  computeCreditTotals,
  computeCustomerCreditSummary,
  CreditDatePeriod,
  CreditStatusFilter,
  CustomerCreditSummary,
  entryMatchesSearch,
  matchesCreditDateFilter,
  summaryMatchesSearch,
} from '../../lib/creditReports';
import { exportCustomerCreditReportPdf } from '../../lib/creditReportPdf';
import { RecordCreditPaymentModal } from '../common/RecordCreditPaymentModal';

type CreditReportTab = 'statements' | 'orders' | 'payments' | 'waiters' | 'cashiers' | 'audit';

const PERIOD_OPTIONS: { id: CreditDatePeriod; label: string }[] = [
  { id: 'all', label: 'All Dates' },
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'custom', label: 'Custom' },
];

const STATUS_BADGE: Record<CreditStatus, { label: string; cls: string }> = {
  unpaid: {
    label: 'Unpaid',
    cls: 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/70',
  },
  partial: {
    label: 'Partially Paid',
    cls: 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/70',
  },
  paid: {
    label: 'Paid',
    cls: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70',
  },
};

export const CustomerCreditReportsScreen: React.FC<{ initialCustomerId?: string | null }> = ({
  initialCustomerId = null,
}) => {
  const { state, currentStaff, showToast } = usePOS();
  const { settings, customers, orders, auditLogs } = state;

  const [tab, setTab] = useState<CreditReportTab>('statements');
  const [period, setPeriod] = useState<CreditDatePeriod>('all');
  const [dateFrom, setDateFrom] = useState(() =>
    new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)
  );
  const [dateTo, setDateTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [statusFilter, setStatusFilter] = useState<CreditStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    if (initialCustomerId) {
      initial.add(initialCustomerId);
    } else if (customers.length > 0) {
      const top = [...customers].sort((a, b) => b.balance - a.balance)[0];
      if (top?.id) initial.add(top.id);
    }
    return initial;
  });
  const [payingCustomer, setPayingCustomer] = useState<Customer | null>(null);

  const allowed = canAccessCreditReports(currentStaff);
  const canCollect = canCollectCreditPayments(currentStaff);

  const fmt = (n: number) => formatMoney(n, settings.currency, settings.exchangeRate);

  const allSummaries = useMemo(
    () =>
      customers
        .map((c) => computeCustomerCreditSummary(c, orders))
        .sort((a, b) => b.remainingBalance - a.remainingBalance || b.originalCredit - a.originalCredit),
    [customers, orders]
  );

  const filteredSummaries = useMemo(() => {
    return allSummaries.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (period !== 'all') {
        const hasEntryInPeriod =
          s.entries.some((e) => matchesCreditDateFilter(e.createdAt, period, dateFrom, dateTo)) ||
          (s.entries.length === 0 &&
            matchesCreditDateFilter(s.lastActivityAt, period, dateFrom, dateTo));
        if (!hasEntryInPeriod) return false;
      }
      if (!summaryMatchesSearch(s, searchQuery)) return false;
      return true;
    });
  }, [allSummaries, statusFilter, period, dateFrom, dateTo, searchQuery]);

  const filteredEntries = useMemo(() => {
    const out = filteredSummaries.flatMap((s) => s.entries);
    return out
      .filter((e) => matchesCreditDateFilter(e.createdAt, period, dateFrom, dateTo))
      .filter((e) => entryMatchesSearch(e, searchQuery))
      .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
  }, [filteredSummaries, period, dateFrom, dateTo, searchQuery]);

  const filteredCharges = useMemo(
    () => filteredEntries.filter((e) => e.type === 'charge'),
    [filteredEntries]
  );
  const filteredPayments = useMemo(
    () => filteredEntries.filter((e) => e.type === 'payment'),
    [filteredEntries]
  );

  const totals = useMemo(() => computeCreditTotals(filteredSummaries), [filteredSummaries]);
  const waiterStats = useMemo(() => buildWaiterCreditPerformance(filteredEntries), [filteredEntries]);
  const cashierStats = useMemo(() => buildCashierCreditActivity(filteredEntries), [filteredEntries]);

  const creditAuditLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return auditLogs
      .filter((l) => {
        const hay = `${l.module} ${l.action} ${l.details}`.toLowerCase();
        const isRelevant =
          hay.includes('credit') ||
          hay.includes('customer') ||
          hay.includes('payment') ||
          hay.includes('refund');
        if (!isRelevant) return false;
        if (!matchesCreditDateFilter(l.createdAt, period, dateFrom, dateTo)) return false;
        if (q && !`${l.actorName} ${hay}`.includes(q)) return false;
        return true;
      })
      .slice(0, 120);
  }, [auditLogs, period, dateFrom, dateTo, searchQuery]);

  const periodLabel = useMemo(() => {
    if (period === 'all') return 'All Time';
    if (period === 'custom') return `${dateFrom} to ${dateTo}`;
    return period.charAt(0).toUpperCase() + period.slice(1);
  }, [period, dateFrom, dateTo]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleExportPdf = async (singleSummary?: CustomerCreditSummary) => {
    try {
      const targetSummaries = singleSummary ? [singleSummary] : filteredSummaries;
      const targetTotals = singleSummary ? computeCreditTotals([singleSummary]) : totals;
      await exportCustomerCreditReportPdf({
        restaurantName: settings.restaurantName,
        location: settings.location,
        phone: settings.phone,
        currency: settings.currency,
        exchangeRate: settings.exchangeRate,
        periodLabel,
        searchQuery: singleSummary ? singleSummary.customer.name : searchQuery,
        totals: targetTotals,
        summaries: targetSummaries,
        waiters: singleSummary ? [] : waiterStats,
        cashiers: singleSummary ? [] : cashierStats,
        generatedBy: currentStaff?.name || 'Admin',
        filename: singleSummary
          ? `credit-statement-${singleSummary.customer.name.replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase()}.pdf`
          : `customer-credit-report-${new Date().toISOString().slice(0, 10)}.pdf`,
      });
      showToast(
        singleSummary
          ? `PDF statement downloaded for ${singleSummary.customer.name}`
          : 'Customer Credit Report PDF downloaded',
        'success'
      );
    } catch {
      showToast('Failed to generate PDF report.', 'error');
    }
  };

  const handleExportCsv = () => {
    const header = [
      'Type',
      'DateTime',
      'Customer',
      'Phone',
      'Invoice',
      'Order',
      'Waiter',
      'Cashier',
      'PaymentMethod',
      'AmountUSD',
      'BalanceAfterUSD',
      'Items',
      'Note',
    ];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredEntries.map((e) => [
      e.type.toUpperCase(),
      new Date(e.createdAt).toISOString(),
      e.customerName,
      e.customerPhone,
      e.linkedInvoiceNumber,
      e.linkedOrderNumber,
      e.linkedWaiterName,
      e.linkedCashierName,
      e.type === 'payment' ? (e.paymentMethod || 'cash').toUpperCase() : 'CREDIT',
      e.amount.toFixed(2),
      e.computedBalanceAfter.toFixed(2),
      e.linkedItems.map((i) => `${i.qty}x ${i.name} @$${i.unitPrice.toFixed(2)}`).join(' | '),
      e.note,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `customer-credit-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Credit ledger exported to CSV', 'success');
  };

  if (!allowed) {
    return (
      <div className="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-8 text-center space-y-2 max-w-xl mx-auto my-8">
        <ShieldAlert className="w-8 h-8 text-amber-600 dark:text-amber-400 mx-auto" />
        <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
          Restricted Financial Report
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-300">
          Customer Credit Reports require Admin, Manager, Accountant, or authorized Cashier permissions.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Customer Credit Reports
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Itemized credit statements, waiter & cashier tracking, payment history, and receivables audit trail.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> Print
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={() => handleExportPdf()}
            className="btn-pos-gradient px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" /> Export PDF
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-3.5 space-y-3 no-print">
        <div className="flex flex-col xl:flex-row gap-3">
          {/* Search */}
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search customer, phone, waiter, cashier, order or invoice #..."
              aria-label="Search credit reports"
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* Date period selector */}
          <div className="grid grid-cols-5 sm:flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`px-1.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold whitespace-nowrap text-center cursor-pointer ${
                  period === opt.id
                    ? 'bg-white dark:bg-[#111C35] text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.id === 'all' ? 'All' : opt.label}
              </button>
            ))}
          </div>

          {/* Status selector */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as CreditStatusFilter)}
            aria-label="Filter by credit status"
            className="pl-3 pr-8 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold"
          >
            <option value="all">All Statuses</option>
            <option value="unpaid">Unpaid</option>
            <option value="partial">Partially Paid</option>
            <option value="paid">Paid</option>
          </select>
        </div>

        {period === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 text-xs pt-1 border-t border-slate-100 dark:border-slate-800">
            <span className="text-slate-500 font-medium">Custom Range:</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="Start date"
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            />
            <span className="text-slate-400">to</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="End date"
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            />
          </div>
        )}
      </div>

      {/* Printable area */}
      <div className="print-area space-y-5">
        {/* Print-only header */}
        <div className="hidden print:block border-b border-slate-300 pb-3 mb-4">
          <div className="text-xl font-bold">{settings.restaurantName}</div>
          <div className="text-xs text-slate-600">
            Customer Credit Statement & Receivables Report · Period: {periodLabel} · Generated {new Date().toLocaleString()}
          </div>
        </div>

        {/* Summary KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-4">
            <div className="text-[11px] font-medium text-slate-500">Outstanding Debt</div>
            <div className="font-mono-num text-xl font-bold text-amber-600 dark:text-amber-400 mt-1">
              {fmt(totals.totalOutstanding)}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {totals.unpaidCount + totals.partialCount} open accounts
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-4">
            <div className="text-[11px] font-medium text-slate-500">Total Credit Charged</div>
            <div className="font-mono-num text-xl font-bold text-blue-600 dark:text-blue-400 mt-1">
              {fmt(totals.totalCharged)}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">{filteredCharges.length} credit orders</div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-4">
            <div className="text-[11px] font-medium text-slate-500">Total Collected</div>
            <div className="font-mono-num text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
              {fmt(totals.totalCollected)}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">{filteredPayments.length} payments received</div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-4">
            <div className="text-[11px] font-medium text-slate-500">Collection Rate</div>
            <div className="font-mono-num text-xl font-bold text-indigo-600 dark:text-indigo-400 mt-1">
              {totals.collectionRate.toFixed(1)}%
            </div>
            <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 mt-2 overflow-hidden">
              <div
                className="h-full bg-emerald-500 rounded-full transition-all"
                style={{ width: `${Math.min(100, Math.max(0, totals.collectionRate))}%` }}
              />
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-4 col-span-2 lg:col-span-1">
            <div className="text-[11px] font-medium text-slate-500">Account Statuses</div>
            <div className="flex items-center gap-3 mt-2 text-xs font-mono-num font-bold">
              <span className="text-rose-600 dark:text-rose-400">{totals.unpaidCount} U</span>
              <span className="text-amber-600 dark:text-amber-400">{totals.partialCount} P</span>
              <span className="text-emerald-600 dark:text-emerald-400">{totals.paidCount} Pd</span>
            </div>
            <div className="text-[11px] text-slate-400 mt-1">Unpaid · Partial · Paid</div>
          </div>
        </div>

        {/* Sub-view tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-print">
          {([
            { id: 'statements', label: `Statements (${filteredSummaries.length})`, icon: UserCheck },
            { id: 'orders', label: `Credit Orders (${filteredCharges.length})`, icon: Receipt },
            { id: 'payments', label: `Payments Ledger (${filteredPayments.length})`, icon: Wallet },
            { id: 'waiters', label: `Waiter Performance (${waiterStats.length})`, icon: Users },
            { id: 'cashiers', label: `Cashier Activity (${cashierStats.length})`, icon: CreditCard },
            { id: 'audit', label: `Audit Logs (${creditAuditLogs.length})`, icon: History },
          ] as { id: CreditReportTab; label: string; icon: React.ComponentType<{ className?: string }> }[]).map(
            (item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            }
          )}
        </div>

        {/* TAB 1: CUSTOMER STATEMENTS */}
        {tab === 'statements' && (
          <div className="space-y-4">
            {filteredSummaries.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-10 text-center text-xs text-slate-500">
                No customer credit statements match the current filters.
              </div>
            ) : (
              filteredSummaries.map((s) => {
                const isOpen = expandedIds.has(s.customer.id);
                const badge = STATUS_BADGE[s.status];
                return (
                  <section
                    key={s.customer.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-hidden"
                  >
                    <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <button
                        type="button"
                        onClick={() => toggleExpand(s.customer.id)}
                        className="flex items-start gap-3 text-left flex-1 min-w-0 cursor-pointer"
                      >
                        <span className="mt-1 text-slate-400 shrink-0 no-print">
                          {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                        </span>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                              {s.customer.name}
                            </h3>
                            <span
                              className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${badge.cls}`}
                            >
                              {badge.label}
                            </span>
                            {s.customer.customerCode && (
                              <span className="text-[11px] font-mono-num text-slate-400">
                                {s.customer.customerCode}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {s.customer.phone || 'No phone'} · Limit:{' '}
                            <span className="font-mono-num">{fmt(s.customer.creditLimit)}</span> · Available:{' '}
                            <span className="font-mono-num">{fmt(s.availableCredit)}</span>
                          </div>
                        </div>
                      </button>

                      <div className="flex flex-wrap items-center gap-4 lg:gap-6">
                        <div className="grid grid-cols-3 gap-4 text-xs">
                          <div>
                            <div className="text-[11px] text-slate-500">Original Credit</div>
                            <div className="font-mono-num font-bold text-slate-900 dark:text-white">
                              {fmt(s.originalCredit)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] text-slate-500">Total Paid</div>
                            <div className="font-mono-num font-bold text-emerald-600 dark:text-emerald-400">
                              {fmt(s.totalPaid)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] text-slate-500">Remaining</div>
                            <div className="font-mono-num font-bold text-amber-600 dark:text-amber-400">
                              {fmt(s.remainingBalance)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 no-print">
                          <button
                            type="button"
                            onClick={() => handleExportPdf(s)}
                            aria-label={`Export PDF statement for ${s.customer.name}`}
                            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <FileDown className="w-3.5 h-3.5" /> PDF
                          </button>
                          {canCollect && s.remainingBalance > 0 && (
                            <button
                              type="button"
                              onClick={() => setPayingCustomer(s.customer)}
                              className="btn-pos-gradient px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <CreditCard className="w-3.5 h-3.5" /> Collect Payment
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {isOpen && (
                      <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D162B] p-4 sm:p-5 space-y-5">
                        {/* Charged Orders & Itemized Products */}
                        <div className="space-y-2.5">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Orders & Items Charged to Credit ({s.charges.length})
                          </h4>
                          {s.charges.length === 0 ? (
                            <div className="text-xs text-slate-500 italic">No credit orders recorded yet.</div>
                          ) : (
                            <div className="space-y-3">
                              {s.charges.map((ch) => (
                                <div
                                  key={ch.id}
                                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-hidden"
                                >
                                  <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                                    <div className="space-y-0.5">
                                      <div className="flex flex-wrap items-center gap-2 font-semibold">
                                        <span className="font-mono-num text-blue-600 dark:text-blue-400">
                                          {ch.linkedInvoiceNumber}
                                        </span>
                                        {ch.linkedOrderNumber !== ch.linkedInvoiceNumber && (
                                          <span className="font-mono-num text-slate-400">
                                            ({ch.linkedOrderNumber})
                                          </span>
                                        )}
                                        {ch.tableNumber && (
                                          <span className="text-slate-500">· Table {ch.tableNumber}</span>
                                        )}
                                        <span className="text-slate-400 font-normal">
                                          {new Date(ch.createdAt).toLocaleString()}
                                        </span>
                                      </div>
                                      <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5">
                                        <span>Waiter: <strong className="text-slate-700 dark:text-slate-200">{ch.linkedWaiterName}</strong></span>
                                        <span>Charged by: <strong className="text-slate-700 dark:text-slate-200">{ch.linkedCashierName}</strong></span>
                                      </div>
                                    </div>
                                    <div className="text-left sm:text-right">
                                      <div className="font-mono-num text-sm font-bold text-slate-900 dark:text-white">
                                        {fmt(ch.amount)}
                                      </div>
                                      <div className="text-[11px] text-slate-500 font-mono-num">
                                        Bal after: {fmt(ch.computedBalanceAfter)}
                                      </div>
                                    </div>
                                  </div>

                                  {ch.linkedItems.length > 0 ? (
                                    <div className="overflow-x-auto">
                                      <table className="w-full text-xs">
                                        <thead>
                                          <tr className="text-[11px] text-slate-500 border-b border-slate-100 dark:border-slate-800/80 text-left">
                                            <th className="py-2 px-4 font-medium">Item</th>
                                            <th className="py-2 px-4 font-medium text-right">Qty</th>
                                            <th className="py-2 px-4 font-medium text-right">Unit Price</th>
                                            <th className="py-2 px-4 font-medium text-right">Line Total</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                                          {ch.linkedItems.map((it, idx) => (
                                            <tr key={`${ch.id}-it-${idx}`}>
                                              <td className="py-2 px-4 font-medium text-slate-800 dark:text-slate-100">
                                                {it.name}
                                                {it.modifiers && it.modifiers.length > 0 && (
                                                  <span className="text-[11px] text-slate-400 ml-1">
                                                    ({it.modifiers.join(', ')})
                                                  </span>
                                                )}
                                              </td>
                                              <td className="py-2 px-4 text-right font-mono-num">{it.qty}</td>
                                              <td className="py-2 px-4 text-right font-mono-num">{fmt(it.unitPrice)}</td>
                                              <td className="py-2 px-4 text-right font-mono-num font-semibold">
                                                {fmt(it.total)}
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  ) : (
                                    <div className="px-4 py-2.5 text-xs text-slate-500">
                                      {ch.note || 'Legacy credit charge entry (no item breakdown stored).'}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Payment History */}
                        <div className="space-y-2.5">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Credit Payment History ({s.payments.length})
                          </h4>
                          {s.payments.length === 0 ? (
                            <div className="text-xs text-slate-500 italic">No credit payments recorded yet.</div>
                          ) : (
                            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-x-auto">
                              <table className="w-full text-xs">
                                <thead>
                                  <tr className="text-[11px] text-slate-500 border-b border-slate-100 dark:border-slate-800 text-left">
                                    <th className="py-2.5 px-4 font-medium">Date & Exact Time</th>
                                    <th className="py-2.5 px-4 font-medium">Method</th>
                                    <th className="py-2.5 px-4 font-medium">Cashier</th>
                                    <th className="py-2.5 px-4 font-medium">Note</th>
                                    <th className="py-2.5 px-4 font-medium text-right">Amount Paid</th>
                                    <th className="py-2.5 px-4 font-medium text-right">Balance After</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                                  {s.payments.map((p) => (
                                    <tr key={p.id}>
                                      <td className="py-2.5 px-4 font-mono-num whitespace-nowrap">
                                        {new Date(p.createdAt).toLocaleString()}
                                      </td>
                                      <td className="py-2.5 px-4 uppercase font-semibold text-blue-600 dark:text-blue-400">
                                        {p.paymentMethod || 'cash'}
                                      </td>
                                      <td className="py-2.5 px-4 font-medium">{p.linkedCashierName}</td>
                                      <td className="py-2.5 px-4 text-slate-500">{p.note || '—'}</td>
                                      <td className="py-2.5 px-4 text-right font-mono-num font-bold text-emerald-600 dark:text-emerald-400">
                                        -{fmt(p.amount)}
                                      </td>
                                      <td className="py-2.5 px-4 text-right font-mono-num font-semibold">
                                        {fmt(p.computedBalanceAfter)}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </section>
                );
              })
            )}
          </div>
        )}

        {/* TAB 2: CREDIT ORDERS */}
        {tab === 'orders' && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                  <th className="p-3.5">Date & Time</th>
                  <th className="p-3.5">Invoice / Order</th>
                  <th className="p-3.5">Customer</th>
                  <th className="p-3.5">Items Charged</th>
                  <th className="p-3.5">Waiter</th>
                  <th className="p-3.5">Cashier</th>
                  <th className="p-3.5 text-right">Order Total</th>
                  <th className="p-3.5 text-right">Credit Charged</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredCharges.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-slate-500">
                      No credit orders found for the selected filter.
                    </td>
                  </tr>
                ) : (
                  filteredCharges.map((ch) => (
                    <tr key={ch.id} className="align-top">
                      <td className="p-3.5 font-mono-num whitespace-nowrap">
                        {new Date(ch.createdAt).toLocaleString()}
                      </td>
                      <td className="p-3.5 font-mono-num font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                        <div>{ch.linkedInvoiceNumber}</div>
                        {ch.linkedOrderNumber !== ch.linkedInvoiceNumber && (
                          <div className="text-[11px] text-slate-400">{ch.linkedOrderNumber}</div>
                        )}
                      </td>
                      <td className="p-3.5 font-semibold whitespace-nowrap">{ch.customerName}</td>
                      <td className="p-3.5 min-w-[200px]">
                        {ch.linkedItems.length > 0 ? (
                          <ul className="space-y-0.5">
                            {ch.linkedItems.map((it, i) => (
                              <li key={i} className="text-slate-700 dark:text-slate-200">
                                {it.qty}× {it.name}{' '}
                                <span className="font-mono-num text-slate-400">(@{fmt(it.unitPrice)})</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="text-slate-500">{ch.note || '—'}</span>
                        )}
                      </td>
                      <td className="p-3.5 whitespace-nowrap">{ch.linkedWaiterName}</td>
                      <td className="p-3.5 whitespace-nowrap">{ch.linkedCashierName}</td>
                      <td className="p-3.5 text-right font-mono-num">{fmt(ch.linkedOrderTotal)}</td>
                      <td className="p-3.5 text-right font-mono-num font-bold text-amber-600 dark:text-amber-400">
                        {fmt(ch.amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 3: PAYMENTS LEDGER */}
        {tab === 'payments' && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                  <th className="p-3.5">Date & Exact Time</th>
                  <th className="p-3.5">Customer</th>
                  <th className="p-3.5">Payment Method</th>
                  <th className="p-3.5">Received By (Cashier)</th>
                  <th className="p-3.5">Note</th>
                  <th className="p-3.5 text-right">Amount Paid</th>
                  <th className="p-3.5 text-right">Remaining Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredPayments.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-500">
                      No credit payments found for the selected filter.
                    </td>
                  </tr>
                ) : (
                  filteredPayments.map((p) => (
                    <tr key={p.id}>
                      <td className="p-3.5 font-mono-num whitespace-nowrap">
                        {new Date(p.createdAt).toLocaleString()}
                      </td>
                      <td className="p-3.5 font-semibold whitespace-nowrap">{p.customerName}</td>
                      <td className="p-3.5 uppercase font-bold text-blue-600 dark:text-blue-400">
                        {p.paymentMethod || 'cash'}
                      </td>
                      <td className="p-3.5 whitespace-nowrap">{p.linkedCashierName}</td>
                      <td className="p-3.5 text-slate-500">{p.note || '—'}</td>
                      <td className="p-3.5 text-right font-mono-num font-bold text-emerald-600 dark:text-emerald-400">
                        {fmt(p.amount)}
                      </td>
                      <td className="p-3.5 text-right font-mono-num font-semibold">
                        {fmt(p.computedBalanceAfter)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 4: WAITER PERFORMANCE */}
        {tab === 'waiters' && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                  <th className="p-3.5">Waiter</th>
                  <th className="p-3.5 text-right">Credit Orders Served</th>
                  <th className="p-3.5 text-right">Items Served</th>
                  <th className="p-3.5 text-right">Unique Customers</th>
                  <th className="p-3.5 text-right">Total Credit Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {waiterStats.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-slate-500">
                      No waiter credit order records in this period.
                    </td>
                  </tr>
                ) : (
                  waiterStats.map((w) => (
                    <tr key={w.waiterName}>
                      <td className="p-3.5 font-semibold">{w.waiterName}</td>
                      <td className="p-3.5 text-right font-mono-num">{w.ordersCount}</td>
                      <td className="p-3.5 text-right font-mono-num">{w.itemsCount}</td>
                      <td className="p-3.5 text-right font-mono-num">{w.customersServed}</td>
                      <td className="p-3.5 text-right font-mono-num font-bold text-blue-600 dark:text-blue-400">
                        {fmt(w.totalCreditAmount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 5: CASHIER ACTIVITY */}
        {tab === 'cashiers' && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                  <th className="p-3.5">Cashier</th>
                  <th className="p-3.5 text-right">Credit Charged</th>
                  <th className="p-3.5 text-right">Collected (Cash)</th>
                  <th className="p-3.5 text-right">Collected (Card)</th>
                  <th className="p-3.5 text-right">Collected (ZAAD)</th>
                  <th className="p-3.5 text-right">Collected (eDahab)</th>
                  <th className="p-3.5 text-right">Total Collected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {cashierStats.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-500">
                      No cashier credit charges or collections in this period.
                    </td>
                  </tr>
                ) : (
                  cashierStats.map((c) => (
                    <tr key={c.cashierName}>
                      <td className="p-3.5 font-semibold whitespace-nowrap">{c.cashierName}</td>
                      <td className="p-3.5 text-right font-mono-num text-amber-600 dark:text-amber-400 font-semibold">
                        {fmt(c.totalCharged)}{' '}
                        <span className="text-[11px] text-slate-400 font-normal">({c.chargesCount})</span>
                      </td>
                      <td className="p-3.5 text-right font-mono-num">{fmt(c.byMethod.cash)}</td>
                      <td className="p-3.5 text-right font-mono-num">{fmt(c.byMethod.card)}</td>
                      <td className="p-3.5 text-right font-mono-num">{fmt(c.byMethod.zaad)}</td>
                      <td className="p-3.5 text-right font-mono-num">{fmt(c.byMethod.edahab)}</td>
                      <td className="p-3.5 text-right font-mono-num font-bold text-emerald-600 dark:text-emerald-400">
                        {fmt(c.totalCollected)}{' '}
                        <span className="text-[11px] text-slate-400 font-normal">({c.collectionsCount})</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 6: AUDIT LOGS */}
        {tab === 'audit' && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                  <th className="p-3.5">Date & Time</th>
                  <th className="p-3.5">Actor</th>
                  <th className="p-3.5">Role</th>
                  <th className="p-3.5">Action</th>
                  <th className="p-3.5">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {creditAuditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-slate-500">
                      No credit or payment audit logs in this period.
                    </td>
                  </tr>
                ) : (
                  creditAuditLogs.map((l) => (
                    <tr key={l.id}>
                      <td className="p-3.5 font-mono-num whitespace-nowrap">
                        {new Date(l.createdAt).toLocaleString()}
                      </td>
                      <td className="p-3.5 font-semibold whitespace-nowrap">{l.actorName}</td>
                      <td className="p-3.5 capitalize text-slate-500">{l.actorRole}</td>
                      <td className="p-3.5 font-medium whitespace-nowrap">{l.action}</td>
                      <td className="p-3.5 text-slate-600 dark:text-slate-300 min-w-[240px]">
                        {l.details}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {payingCustomer && (
        <RecordCreditPaymentModal
          customer={payingCustomer}
          onClose={() => setPayingCustomer(null)}
        />
      )}
    </div>
  );
};
