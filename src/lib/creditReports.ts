import type {
  CreditLineItem,
  CreditPaymentMethod,
  CreditStatus,
  Customer,
  CustomerCreditEntry,
  Order,
  StaffMember,
} from '../types/pos';

export type CreditDatePeriod = 'all' | 'daily' | 'weekly' | 'monthly' | 'custom';
export type CreditStatusFilter = 'all' | CreditStatus;

export interface EnrichedCreditEntry extends CustomerCreditEntry {
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerCode: string;
  computedBalanceBefore: number;
  computedBalanceAfter: number;
  linkedOrderNumber: string;
  linkedInvoiceNumber: string;
  linkedItems: CreditLineItem[];
  linkedOrderTotal: number;
  linkedWaiterName: string;
  linkedCashierName: string;
}

export interface CustomerCreditSummary {
  customer: Customer;
  originalCredit: number;
  totalPaid: number;
  remainingBalance: number;
  availableCredit: number;
  status: CreditStatus;
  chargeCount: number;
  paymentCount: number;
  lastActivityAt: string | null;
  entries: EnrichedCreditEntry[];
  charges: EnrichedCreditEntry[];
  payments: EnrichedCreditEntry[];
}

export interface CreditTotals {
  totalCustomersWithCredit: number;
  totalCharged: number;
  totalCollected: number;
  totalOutstanding: number;
  unpaidCount: number;
  partialCount: number;
  paidCount: number;
  collectionRate: number;
}

export interface WaiterCreditPerformance {
  waiterName: string;
  ordersCount: number;
  itemsCount: number;
  totalCreditAmount: number;
  customersServed: number;
}

export interface CashierCreditActivity {
  cashierName: string;
  chargesCount: number;
  totalCharged: number;
  collectionsCount: number;
  totalCollected: number;
  byMethod: Record<CreditPaymentMethod, number>;
}

const ROUND = (n: number): number => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

export function roundMoney(n: number): number {
  return ROUND(n);
}

export function canAccessCreditReports(staff: StaffMember | null): boolean {
  if (!staff || !staff.active) return false;
  if (staff.role === 'admin' || staff.role === 'manager' || staff.role === 'accountant') {
    return true;
  }
  return Boolean(
    staff.role === 'cashier' &&
      (staff.permissions?.canViewReports ||
        staff.permissions?.canProcessPayments ||
        staff.permissions?.canAccessFinance)
  );
}

export function canCollectCreditPayments(staff: StaffMember | null): boolean {
  if (!staff || !staff.active) return false;
  return (
    staff.role === 'admin' ||
    staff.role === 'manager' ||
    Boolean(staff.permissions?.canProcessPayments)
  );
}

export function extractOrderNumberFromNote(note: string): string | null {
  const m = String(note || '').match(/\b(ORD-[A-Za-z0-9-]+)\b/i);
  return m ? m[1].toUpperCase() : null;
}

export function normalizePaymentMethod(entry: CustomerCreditEntry): CreditPaymentMethod {
  if (entry.paymentMethod) return entry.paymentMethod;
  const note = String(entry.note || '').toLowerCase();
  if (note.includes('zaad')) return 'zaad';
  if (note.includes('edahab') || note.includes('e-dahab')) return 'edahab';
  if (note.includes('card') || note.includes('visa') || note.includes('mastercard')) return 'card';
  if (note.includes('mobile') || note.includes('evc')) return 'mobile';
  return 'cash';
}

export function deriveCreditStatus(
  originalCredit: number,
  totalPaid: number,
  remainingBalance: number
): CreditStatus {
  const bal = Math.max(0, ROUND(remainingBalance));
  if (bal <= 0.009) return 'paid';
  if (totalPaid > 0.009 && bal < Math.max(originalCredit, bal) - 0.009) return 'partial';
  return 'unpaid';
}

function findMatchingOrder(entry: CustomerCreditEntry, orders: Order[]): Order | null {
  if (entry.orderId) {
    const byId = orders.find((o) => o.id === entry.orderId);
    if (byId) return byId;
  }
  const orderNo = entry.orderNumber || extractOrderNumberFromNote(entry.note);
  if (orderNo) {
    const upper = orderNo.toUpperCase();
    const byNo = orders.find((o) => o.orderNumber.toUpperCase() === upper);
    if (byNo) return byNo;
  }
  return null;
}

function snapshotItemsFromOrder(order: Order): CreditLineItem[] {
  return order.items.map((item) => ({
    menuItemId: item.menuItemId,
    name: item.variantName ? `${item.name} (${item.variantName})` : item.name,
    qty: item.qty,
    unitPrice: ROUND(item.unitPrice),
    total: ROUND(item.unitPrice * item.qty),
    station: item.station,
    variantName: item.variantName,
    modifiers: item.modifiers,
  }));
}

export function computeCustomerCreditSummary(
  customer: Customer,
  orders: Order[] = []
): CustomerCreditSummary {
  const rawHistory = Array.isArray(customer.history) ? customer.history : [];
  // Sort chronologically (oldest first) to compute accurate running balances
  const chronological = [...rawHistory].sort((a, b) => {
    const ta = Date.parse(a.createdAt || '') || 0;
    const tb = Date.parse(b.createdAt || '') || 0;
    if (ta !== tb) return ta - tb;
    return String(a.id).localeCompare(String(b.id));
  });

  let runningBalance = 0;
  let totalCharged = 0;
  let totalPaid = 0;

  const enrichedAsc: EnrichedCreditEntry[] = chronological.map((entry) => {
    const amt = Math.max(0, ROUND(entry.amount));
    const computedBefore =
      typeof entry.balanceBefore === 'number' && Number.isFinite(entry.balanceBefore)
        ? ROUND(entry.balanceBefore)
        : ROUND(runningBalance);

    if (entry.type === 'charge') {
      totalCharged = ROUND(totalCharged + amt);
      runningBalance = ROUND(runningBalance + amt);
    } else {
      totalPaid = ROUND(totalPaid + amt);
      runningBalance = Math.max(0, ROUND(runningBalance - amt));
    }

    const computedAfter =
      typeof entry.balanceAfter === 'number' && Number.isFinite(entry.balanceAfter)
        ? ROUND(entry.balanceAfter)
        : ROUND(runningBalance);
    // Keep running balance anchored to explicit snapshot if recorded
    runningBalance = computedAfter;

    const matchedOrder = entry.type === 'charge' ? findMatchingOrder(entry, orders) : null;
    const linkedItems: CreditLineItem[] =
      Array.isArray(entry.items) && entry.items.length > 0
        ? entry.items.map((it) => ({
            ...it,
            unitPrice: ROUND(it.unitPrice),
            total: ROUND(typeof it.total === 'number' ? it.total : it.unitPrice * it.qty),
          }))
        : matchedOrder
        ? snapshotItemsFromOrder(matchedOrder)
        : [];

    const linkedOrderNumber =
      entry.orderNumber || matchedOrder?.orderNumber || extractOrderNumberFromNote(entry.note) || '—';
    const linkedInvoiceNumber =
      entry.invoiceNumber ||
      entry.receiptNumber ||
      matchedOrder?.receiptNumber ||
      (linkedOrderNumber !== '—' ? linkedOrderNumber : '—');
    const linkedOrderTotal =
      typeof entry.orderTotal === 'number' && entry.orderTotal > 0
        ? ROUND(entry.orderTotal)
        : matchedOrder
        ? ROUND(matchedOrder.total)
        : amt;
    const linkedWaiterName = entry.waiterName || matchedOrder?.waiterName || 'Unassigned';
    const linkedCashierName =
      entry.cashierName || matchedOrder?.cashierName || (entry.type === 'payment' ? 'Staff' : 'Unknown');

    return {
      ...entry,
      paymentMethod: entry.type === 'payment' ? normalizePaymentMethod(entry) : entry.paymentMethod,
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      customerCode: customer.customerCode || '',
      computedBalanceBefore: computedBefore,
      computedBalanceAfter: computedAfter,
      linkedOrderNumber,
      linkedInvoiceNumber,
      linkedItems,
      linkedOrderTotal,
      linkedWaiterName,
      linkedCashierName,
    };
  });

  // Preserve customer.balance if history is empty (legacy manual balance)
  const storedBalance = Math.max(0, ROUND(customer.balance));
  const remainingBalance = rawHistory.length > 0 ? storedBalance : storedBalance;
  const originalCredit =
    rawHistory.length > 0 ? Math.max(totalCharged, ROUND(storedBalance + totalPaid)) : storedBalance;
  const status = deriveCreditStatus(originalCredit, totalPaid, remainingBalance);

  // Return newest first for UI display
  const entries = [...enrichedAsc].reverse();
  const charges = entries.filter((e) => e.type === 'charge');
  const payments = entries.filter((e) => e.type === 'payment');

  return {
    customer,
    originalCredit: ROUND(originalCredit),
    totalPaid: ROUND(totalPaid),
    remainingBalance: ROUND(remainingBalance),
    availableCredit: Math.max(0, ROUND((customer.creditLimit || 0) - remainingBalance)),
    status,
    chargeCount: charges.length,
    paymentCount: payments.length,
    lastActivityAt: entries[0]?.createdAt || customer.updatedAt || customer.createdAt || null,
    entries,
    charges,
    payments,
  };
}

export function computeCreditTotals(summaries: CustomerCreditSummary[]): CreditTotals {
  let totalCharged = 0;
  let totalCollected = 0;
  let totalOutstanding = 0;
  let unpaidCount = 0;
  let partialCount = 0;
  let paidCount = 0;
  let totalCustomersWithCredit = 0;

  for (const s of summaries) {
    const hasCreditActivity = s.originalCredit > 0 || s.remainingBalance > 0 || s.totalPaid > 0;
    if (!hasCreditActivity) continue;
    totalCustomersWithCredit += 1;
    totalCharged = ROUND(totalCharged + s.originalCredit);
    totalCollected = ROUND(totalCollected + s.totalPaid);
    totalOutstanding = ROUND(totalOutstanding + s.remainingBalance);
    if (s.status === 'paid') paidCount += 1;
    else if (s.status === 'partial') partialCount += 1;
    else unpaidCount += 1;
  }

  const collectionRate = totalCharged > 0 ? ROUND(Math.min(100, (totalCollected / totalCharged) * 100)) : 100;

  return {
    totalCustomersWithCredit,
    totalCharged,
    totalCollected,
    totalOutstanding,
    unpaidCount,
    partialCount,
    paidCount,
    collectionRate,
  };
}

function toLocalDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function matchesCreditDateFilter(
  isoDate: string | null | undefined,
  period: CreditDatePeriod,
  dateFrom = '',
  dateTo = '',
  nowMs = Date.now()
): boolean {
  if (period === 'all') return true;
  if (!isoDate) return false;
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return false;

  if (period === 'daily') {
    const targetDay = toLocalDateStr(new Date(ts));
    const today = toLocalDateStr(new Date(nowMs));
    return targetDay === today;
  }
  if (period === 'weekly') {
    return nowMs - ts <= 7 * 86_400_000 && ts <= nowMs + 86_400_000;
  }
  if (period === 'monthly') {
    return nowMs - ts <= 30 * 86_400_000 && ts <= nowMs + 86_400_000;
  }
  // custom inclusive range
  const dStr = toLocalDateStr(new Date(ts));
  if (dateFrom && dStr < dateFrom) return false;
  if (dateTo && dStr > dateTo) return false;
  return true;
}

export function entryMatchesSearch(entry: EnrichedCreditEntry, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    entry.customerName,
    entry.customerPhone,
    entry.customerCode,
    entry.linkedOrderNumber,
    entry.linkedInvoiceNumber,
    entry.receiptNumber || '',
    entry.linkedWaiterName,
    entry.linkedCashierName,
    entry.note || '',
    entry.paymentMethod || '',
    ...entry.linkedItems.map((i) => i.name),
  ]
    .join(' ')
    .toLowerCase();
  return haystack.includes(q);
}

export function summaryMatchesSearch(summary: CustomerCreditSummary, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const base = `${summary.customer.name} ${summary.customer.phone} ${summary.customer.customerCode || ''}`.toLowerCase();
  if (base.includes(q)) return true;
  return summary.entries.some((e) => entryMatchesSearch(e, q));
}

export function buildWaiterCreditPerformance(entries: EnrichedCreditEntry[]): WaiterCreditPerformance[] {
  const map = new Map<
    string,
    { ordersCount: number; itemsCount: number; totalCreditAmount: number; customers: Set<string> }
  >();
  for (const e of entries) {
    if (e.type !== 'charge') continue;
    const key = e.linkedWaiterName || 'Unassigned';
    const cur = map.get(key) || {
      ordersCount: 0,
      itemsCount: 0,
      totalCreditAmount: 0,
      customers: new Set<string>(),
    };
    cur.ordersCount += 1;
    cur.itemsCount += e.linkedItems.reduce((s, it) => s + (it.qty || 0), 0);
    cur.totalCreditAmount = ROUND(cur.totalCreditAmount + e.amount);
    cur.customers.add(e.customerId);
    map.set(key, cur);
  }
  return Array.from(map.entries())
    .map(([waiterName, v]) => ({
      waiterName,
      ordersCount: v.ordersCount,
      itemsCount: v.itemsCount,
      totalCreditAmount: v.totalCreditAmount,
      customersServed: v.customers.size,
    }))
    .sort((a, b) => b.totalCreditAmount - a.totalCreditAmount);
}

export function buildCashierCreditActivity(entries: EnrichedCreditEntry[]): CashierCreditActivity[] {
  const map = new Map<string, CashierCreditActivity>();
  const ensure = (name: string): CashierCreditActivity => {
    const key = name || 'Unknown';
    const existing = map.get(key);
    if (existing) return existing;
    const created: CashierCreditActivity = {
      cashierName: key,
      chargesCount: 0,
      totalCharged: 0,
      collectionsCount: 0,
      totalCollected: 0,
      byMethod: { cash: 0, card: 0, zaad: 0, edahab: 0, mobile: 0 },
    };
    map.set(key, created);
    return created;
  };

  for (const e of entries) {
    const rec = ensure(e.linkedCashierName);
    if (e.type === 'charge') {
      rec.chargesCount += 1;
      rec.totalCharged = ROUND(rec.totalCharged + e.amount);
    } else {
      rec.collectionsCount += 1;
      rec.totalCollected = ROUND(rec.totalCollected + e.amount);
      const m = normalizePaymentMethod(e);
      rec.byMethod[m] = ROUND(rec.byMethod[m] + e.amount);
    }
  }

  return Array.from(map.values()).sort(
    (a, b) => b.totalCollected + b.totalCharged - (a.totalCollected + a.totalCharged)
  );
}

function dedupeHistoryEntries(
  localHistory: CustomerCreditEntry[] = [],
  remoteHistory: CustomerCreditEntry[] = []
): CustomerCreditEntry[] {
  const byKey = new Map<string, CustomerCreditEntry>();

  const register = (entry: CustomerCreditEntry) => {
    const dedupeKey = entry.idempotencyKey ? `idem:${entry.idempotencyKey}` : `id:${entry.id}`;
    const prev = byKey.get(dedupeKey);
    if (!prev) {
      byKey.set(dedupeKey, entry);
      return;
    }
    // Prefer the richer entry (e.g., with backfilled invoiceNumber/items)
    const merged: CustomerCreditEntry = {
      ...prev,
      ...entry,
      invoiceNumber: entry.invoiceNumber || prev.invoiceNumber,
      receiptNumber: entry.receiptNumber || prev.receiptNumber,
      items:
        Array.isArray(entry.items) && entry.items.length > 0
          ? entry.items
          : prev.items,
      waiterName: entry.waiterName || prev.waiterName,
      cashierName: entry.cashierName || prev.cashierName,
    };
    byKey.set(dedupeKey, merged);
  };

  for (const e of localHistory) register(e);
  for (const e of remoteHistory) register(e);

  return Array.from(byKey.values()).sort((a, b) => {
    const ta = Date.parse(a.createdAt || '') || 0;
    const tb = Date.parse(b.createdAt || '') || 0;
    return tb - ta;
  });
}

function recomputeBalanceFromHistory(history: CustomerCreditEntry[]): number {
  let charged = 0;
  let paid = 0;
  for (const e of history) {
    if (e.type === 'charge') charged = ROUND(charged + Math.max(0, e.amount));
    else paid = ROUND(paid + Math.max(0, e.amount));
  }
  return Math.max(0, ROUND(charged - paid));
}

export function mergeCustomerRecords(
  localCustomers: Customer[],
  remoteCustomers: Customer[]
): Customer[] {
  const byId = new Map<string, Customer>();
  const order: string[] = [];

  for (const c of localCustomers) {
    if (!c.id) continue;
    order.push(c.id);
    byId.set(c.id, c);
  }

  for (const remote of remoteCustomers) {
    if (!remote.id) continue;
    const local = byId.get(remote.id);
    if (!local) {
      order.push(remote.id);
      byId.set(remote.id, remote);
      continue;
    }

    const mergedHistory = dedupeHistoryEntries(local.history, remote.history);
    const localTs = Date.parse(local.updatedAt || local.createdAt || '') || 0;
    const remoteTs = Date.parse(remote.updatedAt || remote.createdAt || '') || 0;
    const newer = remoteTs >= localTs ? remote : local;
    const older = remoteTs >= localTs ? local : remote;

    const historyChangedCount =
      mergedHistory.length !== (local.history?.length || 0) ||
      mergedHistory.length !== (remote.history?.length || 0);

    const balance =
      mergedHistory.length > 0 && historyChangedCount
        ? recomputeBalanceFromHistory(mergedHistory)
        : Math.max(0, ROUND(newer.balance));

    byId.set(remote.id, {
      ...older,
      ...newer,
      balance,
      totalSpent: Math.max(local.totalSpent || 0, remote.totalSpent || 0),
      history: mergedHistory,
      updatedAt: newer.updatedAt || older.updatedAt,
    });
  }

  return order.map((id) => byId.get(id)!).filter(Boolean);
}
