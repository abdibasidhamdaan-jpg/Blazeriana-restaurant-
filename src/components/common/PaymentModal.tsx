import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  DollarSign,
  Flame,
  Plus,
  Printer,
  Search,
  Share2,
  Split,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import {
  Customer,
  formatMoney,
  Order,
  PaymentMethod,
  RestaurantTable,
  SplitPaymentEntry,
} from '../../types/pos';
import { getEffectiveReceiptConfig } from '../../lib/receiptBuilder';
import { shareReceiptRecord } from '../../lib/receiptExport';
import { calculateOrderTotals, validateDiscountAgainstRules } from '../../lib/businessRules';

interface PaymentModalProps {
  orders: Order[];
  table?: RestaurantTable | null;
  onClose: () => void;
}

const PAYMENT_METHODS: { id: PaymentMethod; label: string }[] = [
  { id: 'cash', label: 'Cash' },
  { id: 'card', label: 'Card' },
  { id: 'mobile', label: 'Mobile' },
  { id: 'zaad', label: 'Zaad' },
  { id: 'edahab', label: 'eDahab' },
  { id: 'credit', label: 'Credit' },
  { id: 'split', label: 'Split' },
];

export const PaymentModal: React.FC<PaymentModalProps> = ({ orders: initialOrders, table, onClose }) => {
  const { state, currentStaff, processPayment, upsertCustomer, issueReceipt, showToast } = usePOS();
  const { settings, customers, businessRules } = state;
  const receiptConfig = getEffectiveReceiptConfig(settings);

  // Guard background app-shell auto-refresh while cashier is actively settling a payment
  useEffect(() => {
    window.__POS_ACTIVE_CHECKOUT__ = true;
    return () => {
      window.__POS_ACTIVE_CHECKOUT__ = false;
    };
  }, []);

  // Always read live orders from global state so partial payments refresh balances immediately
  const orderIds = useMemo(() => initialOrders.map((o) => o.id), [initialOrders]);
  const liveOrders = useMemo(() => {
    const mapped = orderIds
      .map((id) => state.orders.find((o) => o.id === id) || initialOrders.find((o) => o.id === id))
      .filter((o): o is Order => Boolean(o));
    // Original order first, then extra orders in chronological order
    return [...mapped].sort((a, b) => {
      if (Boolean(a.isExtraOrder) !== Boolean(b.isExtraOrder)) return a.isExtraOrder ? 1 : -1;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });
  }, [initialOrders, orderIds, state.orders]);

  const unpaidOrders = useMemo(
    () => liveOrders.filter((o) => !['paid', 'cancelled', 'refunded'].includes(o.status)),
    [liveOrders]
  );

  // 'all' pays the combined table bill (original + extra orders); otherwise pay one specific order
  const [scope, setScope] = useState<string>('all');
  const targetOrders = useMemo(() => {
    if (scope === 'all') return unpaidOrders.length > 0 ? unpaidOrders : liveOrders;
    const one = unpaidOrders.find((o) => o.id === scope);
    return one ? [one] : unpaidOrders;
  }, [liveOrders, scope, unpaidOrders]);

  const primaryOrder = targetOrders[0] || liveOrders[0];
  const exchangeRate = settings.exchangeRate > 0 ? settings.exchangeRate : 10000;

  // Discount, Service Charge, Delivery Fee, Tip & Party Size
  const existingDiscountTotal = targetOrders.reduce((s, o) => s + o.discount, 0);
  const existingTipTotal = targetOrders.reduce((s, o) => s + (o.tip ?? 0), 0);
  const baseSubtotalForDefaults = targetOrders.reduce((s, o) => s + o.subtotal, 0);
  const existingServiceTotal = targetOrders.reduce((s, o) => s + (o.serviceCharge ?? 0), 0);
  const effectiveRules = useMemo(
    () => ({
      ...businessRules,
      serviceChargeRate:
        businessRules.serviceChargeRate > 0
          ? businessRules.serviceChargeRate
          : receiptConfig.serviceChargeRate || 0,
      deliveryFee:
        typeof businessRules.deliveryFee === 'number'
          ? businessRules.deliveryFee
          : receiptConfig.deliveryFee || 0,
    }),
    [businessRules, receiptConfig.serviceChargeRate, receiptConfig.deliveryFee]
  );

  const defaultServiceFee =
    existingServiceTotal > 0
      ? existingServiceTotal
      : calculateOrderTotals(
          {
            subtotal: baseSubtotalForDefaults,
            taxRate: settings.taxRate,
            orderType: primaryOrder?.orderType,
          },
          effectiveRules
        ).serviceCharge;
  const existingDeliveryTotal = targetOrders.reduce((s, o) => s + (o.deliveryFee ?? 0), 0);
  const defaultDeliveryFee =
    existingDeliveryTotal > 0
      ? existingDeliveryTotal
      : primaryOrder?.orderType === 'delivery'
      ? Number((effectiveRules.deliveryFee || 0).toFixed(2))
      : 0;

  const [discountInput, setDiscountInput] = useState(() => existingDiscountTotal.toFixed(2));
  const [tipInput, setTipInput] = useState(() => existingTipTotal.toFixed(2));
  const [partySizeInput, setPartySizeInput] = useState(() =>
    String(primaryOrder?.partySize || table?.seats || 2)
  );
  const [inputCurrency, setInputCurrency] = useState<'USD' | 'SLSH'>('USD');

  const totals = useMemo(() => {
    const subtotal = targetOrders.reduce((s, o) => s + o.subtotal, 0);
    const baseDiscount = targetOrders.reduce((s, o) => s + o.discount, 0);
    const requestedDiscount =
      currentStaff?.permissions.canApplyDiscounts && discountInput !== ''
        ? Math.max(0, Number(discountInput) || 0)
        : baseDiscount;
    const discCheck = validateDiscountAgainstRules(
      requestedDiscount,
      subtotal,
      currentStaff?.role,
      effectiveRules
    );
    const totalDiscount = Math.max(baseDiscount, discCheck.appliedAmount);
    const extraDiscount = Math.max(0, totalDiscount - baseDiscount);
    const computed = calculateOrderTotals(
      {
        subtotal,
        taxRate: settings.taxRate,
        discount: totalDiscount,
        orderType: primaryOrder?.orderType,
        serviceChargeOverride: existingServiceTotal > 0 ? existingServiceTotal : undefined,
        deliveryFeeOverride: existingDeliveryTotal > 0 ? existingDeliveryTotal : undefined,
        tip: Math.max(0, Number(tipInput) || 0),
      },
      effectiveRules
    );
    const paid = targetOrders.reduce((s, o) => s + o.paidAmount, 0);
    const balance = Math.max(0, Number((computed.total - paid).toFixed(2)));
    return {
      subtotal: computed.subtotal,
      tax: computed.tax,
      baseDiscount,
      extraDiscount,
      totalDiscount: computed.discount,
      serviceFee: computed.serviceCharge,
      deliveryFee: computed.deliveryFee,
      tip: computed.tip,
      grossTotal: computed.total,
      paid,
      balance,
    };
  }, [
    currentStaff?.permissions.canApplyDiscounts,
    currentStaff?.role,
    discountInput,
    effectiveRules,
    existingDeliveryTotal,
    existingServiceTotal,
    primaryOrder?.orderType,
    settings.taxRate,
    targetOrders,
    tipInput,
  ]);

  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [amountInput, setAmountInput] = useState(() => totals.balance.toFixed(2));
  const [splitEntries, setSplitEntries] = useState<SplitPaymentEntry[]>([
    { method: 'cash', amount: Number((totals.balance / 2).toFixed(2)) },
    { method: 'zaad', amount: Number((totals.balance - Number((totals.balance / 2).toFixed(2))).toFixed(2)) },
  ]);
  const [paymentError, setPaymentError] = useState('');

  // Customer selection & quick creation (always inside modal, never leaves payment)
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(primaryOrder?.customerId || '');
  const [customerSearch, setCustomerSearch] = useState('');
  const [showNewCustomerForm, setShowNewCustomerForm] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustCode, setNewCustCode] = useState('');
  const [newCustNotes, setNewCustNotes] = useState('');
  const [newCustError, setNewCustError] = useState('');

  const canCreateCustomers =
    currentStaff?.role === 'admin' ||
    currentStaff?.role === 'manager' ||
    Boolean(currentStaff?.permissions.canCreateCustomers);

  const selectedCustomer: Customer | null = useMemo(
    () => (selectedCustomerId ? customers.find((c) => c.id === selectedCustomerId) || null : null),
    [customers, selectedCustomerId]
  );

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers.slice(0, 8);
    return customers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          (c.customerCode || '').toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [customerSearch, customers]);

  const setAmountFromUSD = (usd: number) => {
    const clamped = Math.max(0, Number(usd.toFixed(2)));
    setAmountInput(inputCurrency === 'USD' ? clamped.toFixed(2) : Math.round(clamped * exchangeRate).toString());
  };

  const handleCurrencyToggle = (next: 'USD' | 'SLSH') => {
    if (next === inputCurrency) return;
    const raw = Number(amountInput) || 0;
    const usdVal = inputCurrency === 'USD' ? raw : raw / exchangeRate;
    setInputCurrency(next);
    setAmountInput(next === 'USD' ? usdVal.toFixed(2) : Math.round(usdVal * exchangeRate).toString());
  };

  const handleScopeChange = (nextScope: string) => {
    setScope(nextScope);
    const nextTargets =
      nextScope === 'all' ? unpaidOrders : unpaidOrders.filter((o) => o.id === nextScope);
    const nextDisc = nextTargets.reduce((s, o) => s + o.discount, 0);
    const nextBal = nextTargets.reduce((s, o) => s + Math.max(0, o.total - o.paidAmount), 0);
    setDiscountInput(nextDisc.toFixed(2));
    setAmountInput(inputCurrency === 'USD' ? nextBal.toFixed(2) : Math.round(nextBal * exchangeRate).toString());
    setSplitEntries([
      { method: 'cash', amount: Number((nextBal / 2).toFixed(2)) },
      { method: 'zaad', amount: Number((nextBal - Number((nextBal / 2).toFixed(2))).toFixed(2)) },
    ]);
    setPaymentError('');
  };

  const handleDiscountChange = (val: string) => {
    setDiscountInput(val);
    const baseDiscount = targetOrders.reduce((s, o) => s + o.discount, 0);
    const subtotal = targetOrders.reduce((s, o) => s + o.subtotal, 0);
    const tax = targetOrders.reduce((s, o) => s + o.tax, 0);
    const paid = targetOrders.reduce((s, o) => s + o.paidAmount, 0);
    const nextDisc = Math.max(baseDiscount, Number(val) || 0);
    const nextBal = Math.max(
      0,
      subtotal + tax + totals.serviceFee + totals.deliveryFee + totals.tip - nextDisc - paid
    );
    setAmountInput(inputCurrency === 'USD' ? nextBal.toFixed(2) : Math.round(nextBal * exchangeRate).toString());
  };

  const handleTipChangeUSD = (nextTipUSD: number) => {
    const clean = Math.max(0, Number(nextTipUSD.toFixed(2)));
    setTipInput(clean.toFixed(2));
    const nextBal = Math.max(
      0,
      totals.subtotal + totals.tax + totals.serviceFee + totals.deliveryFee + clean - totals.totalDiscount - totals.paid
    );
    setAmountInput(inputCurrency === 'USD' ? nextBal.toFixed(2) : Math.round(nextBal * exchangeRate).toString());
  };

  const handleCreateCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    setNewCustError('');
    const res = upsertCustomer({
      id: `cust-${Date.now()}`,
      name: newCustName.trim(),
      phone: newCustPhone.trim(),
      customerCode: newCustCode.trim() || undefined,
      notes: newCustNotes.trim() || undefined,
      email: '',
      address: '',
      creditLimit: 0,
      balance: 0,
      totalSpent: 0,
      history: [],
      createdAt: new Date().toISOString(),
    });
    if (!res.ok) {
      setNewCustError(res.error || 'Could not create customer.');
      return;
    }
    if (res.customer) {
      setSelectedCustomerId(res.customer.id);
      setCustomerSearch('');
    }
    setNewCustName('');
    setNewCustPhone('');
    setNewCustCode('');
    setNewCustNotes('');
    setShowNewCustomerForm(false);
  };

  const buildLiveOrdersForBill = () => {
    let extraDiscLeft = currentStaff?.permissions.canApplyDiscounts ? totals.extraDiscount : 0;
    return targetOrders.map((o, idx) => {
      const addDisc = Math.min(extraDiscLeft, Math.max(0, o.subtotal + o.tax - o.discount));
      extraDiscLeft = Math.max(0, Number((extraDiscLeft - addDisc).toFixed(2)));
      return idx === 0
        ? {
            ...o,
            discount: Number((o.discount + addDisc).toFixed(2)),
            tip: totals.tip,
            serviceCharge: totals.serviceFee,
            deliveryFee: totals.deliveryFee,
            partySize: Math.max(1, Number(partySizeInput) || 2),
          }
        : {
            ...o,
            discount: Number((o.discount + addDisc).toFixed(2)),
          };
    });
  };

  // Share preview helper builds live preliminary bill snapshot without mutating payment or table state
  const getPreviewSnapshot = () =>
    issueReceipt(buildLiveOrdersForBill(), {
      customer: selectedCustomer,
      table,
      openModal: false,
      persistHistory: false,
      billType: unpaidOrders.length > 0 ? 'preliminary' : 'final',
    });

  // Separate pre-payment PRINT BILL operation — never confirms payment or closes the table
  const handlePrintPreliminaryBill = () => {
    const isUnpaid = targetOrders.some((o) => !['paid', 'cancelled', 'refunded'].includes(o.status));
    issueReceipt(buildLiveOrdersForBill(), {
      customer: selectedCustomer,
      table,
      openModal: true,
      persistHistory: isUnpaid,
      billType: isUnpaid ? 'preliminary' : 'final',
      autoPrint: true,
    });
  };

  const handleConfirmPayment = () => {
    setPaymentError('');
    if (unpaidOrders.length === 0) {
      onClose();
      return;
    }

    const amountUSD =
      method === 'split'
        ? Number(splitEntries.reduce((s, e) => s + (Number(e.amount) || 0), 0).toFixed(2))
        : inputCurrency === 'USD'
        ? Number((Number(amountInput) || 0).toFixed(2))
        : Number(((Number(amountInput) || 0) / exchangeRate).toFixed(2));

    if (amountUSD <= 0) {
      setPaymentError('Enter a valid payment amount greater than zero.');
      return;
    }

    const usesCredit =
      method === 'credit' || (method === 'split' && splitEntries.some((sp) => sp.method === 'credit' && sp.amount > 0));
    if (usesCredit && !selectedCustomerId) {
      setPaymentError('Select an existing customer or click NEW CUSTOMER for credit payments.');
      return;
    }

    // Allocate payment sequentially across target orders (original first, then extra orders)
    let remainingToAllocate = amountUSD;
    let remainingSplit = splitEntries.map((sp) => ({ ...sp, amount: Math.max(0, Number(sp.amount) || 0) }));
    const settledOrders: Order[] = [];
    const batchStamp = Date.now();
    let extraDiscLeft = currentStaff?.permissions.canApplyDiscounts ? totals.extraDiscount : 0;

    for (let i = 0; i < targetOrders.length; i++) {
      if (remainingToAllocate <= 0.005) break;
      const ord = targetOrders[i];
      const serviceForOrder = i === 0 ? defaultServiceFee : 0;
      const deliveryForOrder = i === 0 ? defaultDeliveryFee : 0;
      const tipForOrder = i === 0 ? totals.tip : 0;
      const rawOrderDue = Math.max(
        0,
        ord.subtotal + ord.tax + serviceForOrder + deliveryForOrder + tipForOrder - ord.discount - ord.paidAmount
      );
      const discForOrder = Math.min(extraDiscLeft, rawOrderDue);
      extraDiscLeft = Math.max(0, Number((extraDiscLeft - discForOrder).toFixed(2)));
      const appliedOrderDiscount = Number((ord.discount + discForOrder).toFixed(2));
      const orderFinalTotal = Math.max(
        0,
        ord.subtotal + ord.tax + serviceForOrder + deliveryForOrder + tipForOrder - appliedOrderDiscount
      );
      const orderDue = Math.max(0, Number((orderFinalTotal - ord.paidAmount).toFixed(2)));
      if (orderDue <= 0.005 && discForOrder <= 0) continue;

      const isLast = i === targetOrders.length - 1;
      const payForThis = isLast
        ? Math.min(remainingToAllocate, Math.max(orderDue, remainingToAllocate))
        : Math.min(remainingToAllocate, orderDue);
      const roundedPay = Number(Math.min(payForThis, orderDue).toFixed(2));
      if (roundedPay <= 0 && discForOrder <= 0) continue;

      let orderSplits: SplitPaymentEntry[] | undefined;
      if (method === 'split') {
        let need = roundedPay;
        orderSplits = [];
        remainingSplit = remainingSplit.map((sp) => {
          if (need <= 0.005 || sp.amount <= 0) return sp;
          const take = Math.min(sp.amount, need);
          orderSplits!.push({ method: sp.method, amount: Number(take.toFixed(2)) });
          need = Number((need - take).toFixed(2));
          return { ...sp, amount: Number((sp.amount - take).toFixed(2)) };
        });
      }

      const res = processPayment({
        orderId: ord.id,
        method,
        amount: roundedPay,
        discount: appliedOrderDiscount,
        serviceCharge: serviceForOrder,
        deliveryFee: deliveryForOrder,
        tip: tipForOrder,
        partySize: Math.max(1, Number(partySizeInput) || 2),
        customerId: selectedCustomerId || ord.customerId || null,
        splitPayments: orderSplits,
        idempotencyKey: `pay-${ord.id}-${batchStamp}-${i}`,
      });
      if (!res.ok) {
        setPaymentError(res.error || 'Payment failed.');
        return;
      }
      if (res.order) settledOrders.push(res.order);
      remainingToAllocate = Number((remainingToAllocate - roundedPay).toFixed(2));
    }

    if (settledOrders.length === 0) {
      setPaymentError('Nothing to settle for the selected order.');
      return;
    }

    const allTargetPaid = settledOrders.every((o) => o.status === 'paid') &&
      targetOrders.every((t) => settledOrders.some((s) => s.id === t.id && s.status === 'paid'));

    if (allTargetPaid) {
      issueReceipt(settledOrders, {
        customer: selectedCustomer,
        table,
        openModal: true,
        persistHistory: true,
      });
      // Close modal if all orders passed in are now paid
      const anyUnpaidLeft = orderIds.some((id) => {
        const latest = settledOrders.find((s) => s.id === id) || liveOrders.find((o) => o.id === id);
        return latest && !['paid', 'cancelled', 'refunded'].includes(latest.status);
      });
      if (!anyUnpaidLeft) {
        onClose();
      } else {
        setScope('all');
        setAmountInput('0.00');
      }
    } else {
      // Partial payment: save immutable partial receipt snapshot & keep modal open so Cashier sees updated balance
      issueReceipt(settledOrders, {
        customer: selectedCustomer,
        table,
        openModal: false,
        persistHistory: true,
      });
      const nextDue = Math.max(0, Number((totals.balance - amountUSD).toFixed(2)));
      setAmountInput(inputCurrency === 'USD' ? nextDue.toFixed(2) : Math.round(nextDue * exchangeRate).toString());
    }
  };

  if (!primaryOrder) return null;

  const displayEnteredUSD =
    method === 'split'
      ? splitEntries.reduce((s, e) => s + (Number(e.amount) || 0), 0)
      : inputCurrency === 'USD'
      ? Number(amountInput) || 0
      : (Number(amountInput) || 0) / exchangeRate;

  const activeShiftOpen = state.shifts.some((s) => s.status === 'open');
  const changeUSD = Math.max(0, displayEnteredUSD - totals.balance);
  const stillDueUSD = Math.max(0, totals.balance - displayEnteredUSD);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-full max-w-4xl rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] shadow-2xl overflow-hidden flex flex-col max-h-[94vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/80 dark:bg-slate-900/60">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <CreditCard className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white truncate">
                {table
                  ? `Table ${table.number}${table.name ? ` · ${table.name}` : ''} Payment`
                  : `Checkout · ${primaryOrder.orderNumber}`}
              </h3>
              {unpaidOrders.filter((o) => o.isExtraOrder).length > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[10px] font-bold uppercase">
                  <Flame className="w-3 h-3" />
                  +{unpaidOrders.filter((o) => o.isExtraOrder).length} Extra Order
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Waiter: {primaryOrder.waiterName} · Exchange Rate: 1 USD = {exchangeRate.toLocaleString()} SLSH
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => shareReceiptRecord(getPreviewSnapshot(), showToast)}
              title="Share Receipt"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Share</span>
            </button>
            <button
              type="button"
              onClick={handlePrintPreliminaryBill}
              title="Print Preliminary Bill Before Payment"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-950/60 text-xs font-bold text-amber-800 dark:text-amber-200 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>PRINT BILL</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* LEFT: Complete Order & Extra Orders Breakdown */}
          <div className="lg:col-span-5 space-y-4">
            {unpaidOrders.length > 1 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Select Bill Scope
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleScopeChange('all')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                      scope === 'all'
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-blue-400'
                    }`}
                  >
                    Full Table ({unpaidOrders.length} orders)
                  </button>
                  {unpaidOrders.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => handleScopeChange(o.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                        scope === o.id
                          ? o.isExtraOrder
                            ? 'bg-rose-600 border-rose-600 text-white'
                            : 'bg-blue-600 border-blue-600 text-white'
                          : o.isExtraOrder
                          ? 'border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {o.isExtraOrder ? `EXTRA ${o.orderNumber.split('-').pop()}` : o.orderNumber}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 divide-y divide-slate-200/80 dark:divide-slate-800 max-h-[340px] overflow-y-auto">
              {targetOrders.map((ord) => (
                <div key={ord.id} className="p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono-num text-xs font-bold text-slate-900 dark:text-white truncate">
                        {ord.orderNumber}
                      </span>
                      {ord.isExtraOrder && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-bold uppercase shrink-0">
                          EXTRA · HIGH
                        </span>
                      )}
                    </div>
                    <span className="font-mono-num text-[11px] font-semibold text-slate-500 capitalize">
                      {ord.status.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {ord.items.map((item) => (
                      <div key={item.id} className="text-xs flex justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-slate-800 dark:text-slate-100 font-medium">
                            <span className="font-mono-num font-bold mr-1">{item.qty}x</span>
                            {item.name}
                            {item.variantName ? ` (${item.variantName})` : ''}
                          </div>
                          {item.modifiers.length > 0 && (
                            <div className="text-[10px] text-slate-500 pl-4">+ {item.modifiers.join(', ')}</div>
                          )}
                          {item.notes && (
                            <div className="text-[10px] italic text-amber-700 dark:text-amber-400 pl-4">
                              Note: {item.notes}
                            </div>
                          )}
                        </div>
                        <span className="font-mono-num font-semibold text-slate-900 dark:text-white shrink-0">
                          {formatMoney(item.unitPrice * item.qty, 'USD', exchangeRate)}
                        </span>
                      </div>
                    ))}
                  </div>
                  {ord.paidAmount > 0 && (
                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono-num flex justify-between pt-1 border-t border-dashed border-slate-200 dark:border-slate-700">
                      <span>Already Paid</span>
                      <span>-{formatMoney(ord.paidAmount, 'USD', exchangeRate)}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Dual-Currency Summary Box */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/80 p-4 space-y-2 text-xs">
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Subtotal</span>
                <span className="font-mono-num">{formatMoney(totals.subtotal, 'USD', exchangeRate)}</span>
              </div>
              {totals.serviceFee > 0 && (
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>Service Charge ({receiptConfig.serviceChargeRate}%)</span>
                  <span className="font-mono-num">{formatMoney(totals.serviceFee, 'USD', exchangeRate)}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Tax ({settings.taxRate}%)</span>
                <span className="font-mono-num">{formatMoney(totals.tax, 'USD', exchangeRate)}</span>
              </div>
              {totals.deliveryFee > 0 && (
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>Delivery Fee</span>
                  <span className="font-mono-num">{formatMoney(totals.deliveryFee, 'USD', exchangeRate)}</span>
                </div>
              )}
              {totals.tip > 0 && (
                <div className="flex justify-between text-violet-600 dark:text-violet-400 font-semibold">
                  <span>Tip</span>
                  <span className="font-mono-num">+{formatMoney(totals.tip, 'USD', exchangeRate)}</span>
                </div>
              )}
              {totals.totalDiscount > 0 && (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-semibold">
                  <span>Discount</span>
                  <span className="font-mono-num">-{formatMoney(totals.totalDiscount, 'USD', exchangeRate)}</span>
                </div>
              )}
              {totals.paid > 0 && (
                <div className="flex justify-between text-blue-600 dark:text-blue-400 font-semibold">
                  <span>Paid So Far</span>
                  <span className="font-mono-num">-{formatMoney(totals.paid, 'USD', exchangeRate)}</span>
                </div>
              )}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
                <div className="flex items-baseline justify-between">
                  <span className="text-sm font-bold text-slate-900 dark:text-white">Outstanding (USD)</span>
                  <span className="font-mono-num text-xl font-extrabold text-emerald-600 dark:text-emerald-400">
                    {formatMoney(totals.balance, 'USD', exchangeRate)}
                  </span>
                </div>
                <div className="flex items-baseline justify-between text-slate-500 dark:text-slate-400">
                  <span className="font-semibold">Equivalent (SLSH)</span>
                  <span className="font-mono-num text-sm font-bold">
                    {formatMoney(totals.balance, 'SLSH', exchangeRate)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT: Customer + Payment Method + Currency Entry */}
          <div className="lg:col-span-7 space-y-4">
            {!activeShiftOpen && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200 font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>No active cashier shift is open. Open a shift in Cashier Terminal before processing payment.</span>
              </div>
            )}

            {/* Customer Selection & Quick New Customer */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                  <Users className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>Customer Account</span>
                  {method === 'credit' && (
                    <span className="text-[10px] font-bold text-rose-500">* Required for Credit</span>
                  )}
                </div>
                {canCreateCustomers && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewCustomerForm((v) => !v);
                      setNewCustError('');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer transition-colors min-h-[34px]"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{showNewCustomerForm ? 'Cancel' : 'NEW CUSTOMER'}</span>
                  </button>
                )}
              </div>

              {selectedCustomer && !showNewCustomerForm && (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/35 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-white truncate">
                      {selectedCustomer.name}
                      {selectedCustomer.customerCode && (
                        <span className="ml-1.5 font-mono-num text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                          {selectedCustomer.customerCode}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono-num">
                      {selectedCustomer.phone} · Balance {formatMoney(selectedCustomer.balance, 'USD', exchangeRate)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedCustomerId('')}
                    className="p-1 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-slate-500 cursor-pointer"
                    title="Clear customer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {showNewCustomerForm ? (
                <form onSubmit={handleCreateCustomer} className="space-y-2.5 pt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <input
                      type="text"
                      required
                      value={newCustName}
                      onChange={(e) => setNewCustName(e.target.value)}
                      placeholder="Full Name *"
                      className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white min-h-[40px]"
                    />
                    <input
                      type="tel"
                      required
                      value={newCustPhone}
                      onChange={(e) => setNewCustPhone(e.target.value)}
                      placeholder="Phone Number *"
                      className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono-num min-h-[40px]"
                    />
                    <input
                      type="text"
                      value={newCustCode}
                      onChange={(e) => setNewCustCode(e.target.value)}
                      placeholder="Customer ID (auto if blank)"
                      className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono-num min-h-[40px]"
                    />
                    <input
                      type="text"
                      value={newCustNotes}
                      onChange={(e) => setNewCustNotes(e.target.value)}
                      placeholder="Notes (optional)"
                      className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white min-h-[40px]"
                    />
                  </div>
                  {newCustError && (
                    <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{newCustError}</span>
                    </div>
                  )}
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer min-h-[40px]"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Save & Select Customer</span>
                  </button>
                </form>
              ) : (
                <div className="space-y-1.5">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={customerSearch}
                      onChange={(e) => setCustomerSearch(e.target.value)}
                      placeholder="Search customer by name, phone, or ID..."
                      className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white min-h-[38px]"
                    />
                  </div>
                  {(customerSearch.trim().length > 0 || !selectedCustomer) && filteredCustomers.length > 0 && (
                    <div className="max-h-28 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredCustomers.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setSelectedCustomerId(c.id);
                            setCustomerSearch('');
                          }}
                          className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer ${
                            c.id === selectedCustomerId ? 'bg-blue-50/70 dark:bg-blue-950/30 font-semibold' : ''
                          }`}
                        >
                          <span className="truncate">
                            <span className="font-semibold text-slate-900 dark:text-white">{c.name}</span>
                            {c.customerCode && (
                              <span className="ml-1.5 font-mono-num text-[10px] text-slate-400">
                                {c.customerCode}
                              </span>
                            )}
                          </span>
                          <span className="font-mono-num text-[11px] text-slate-500 shrink-0">{c.phone}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Payment Methods */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Payment Method
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {PAYMENT_METHODS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setMethod(m.id);
                      setPaymentError('');
                    }}
                    className={`py-2.5 px-2 rounded-xl border text-xs font-bold uppercase cursor-pointer transition-colors min-h-[42px] ${
                      method === m.id
                        ? 'border-blue-600 bg-blue-600 text-white shadow-sm'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-400'
                    }`}
                  >
                    {m.id === 'split' ? (
                      <span className="inline-flex items-center gap-1">
                        <Split className="w-3.5 h-3.5" /> {m.label}
                      </span>
                    ) : (
                      m.label
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Cashier-Controlled Tip + Discount + Party Size */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-bold text-slate-800 dark:text-slate-100">Tip (Cashier Controlled)</span>
                <div className="flex flex-wrap gap-1">
                  {[0, 5, 10, 15, 20].map((pct) => {
                    const tipUsd = Number(((totals.subtotal * pct) / 100).toFixed(2));
                    const active = Math.abs(totals.tip - tipUsd) < 0.01;
                    return (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => handleTipChangeUSD(tipUsd)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                          active
                            ? 'bg-violet-600 border-violet-600 text-white'
                            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {pct === 0 ? 'No Tip' : `${pct}%`}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-500">Manual Tip (USD)</span>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={tipInput}
                    onChange={(e) => handleTipChangeUSD(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num min-h-[38px]"
                  />
                </label>
                {currentStaff?.permissions.canApplyDiscounts && (
                  <label className="space-y-1">
                    <span className="text-[11px] font-semibold text-slate-500">Discount (USD)</span>
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      value={discountInput}
                      onChange={(e) => handleDiscountChange(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num min-h-[38px]"
                    />
                  </label>
                )}
                {primaryOrder.orderType === 'dine-in' && (
                  <label className="space-y-1">
                    <span className="text-[11px] font-semibold text-slate-500">Party Size</span>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={partySizeInput}
                      onChange={(e) => setPartySizeInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num min-h-[38px]"
                    />
                  </label>
                )}
              </div>
            </div>

            {/* Amount Input (USD / SLSH) or Split Payment Editor */}
            {method === 'split' ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Split Breakdown (USD)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSplitEntries((prev) => [...prev, { method: 'cash', amount: 0 }])
                    }
                    className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Row
                  </button>
                </div>
                {splitEntries.map((sp, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <select
                      value={sp.method}
                      onChange={(e) =>
                        setSplitEntries((prev) =>
                          prev.map((x, idx) =>
                            idx === i ? { ...x, method: e.target.value as Exclude<PaymentMethod, 'split'> } : x
                          )
                        )
                      }
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs uppercase min-h-[40px]"
                    >
                      <option value="cash">Cash</option>
                      <option value="card">Card</option>
                      <option value="mobile">Mobile Money</option>
                      <option value="zaad">Zaad</option>
                      <option value="edahab">eDahab</option>
                      <option value="credit">Credit</option>
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={sp.amount}
                      onChange={(e) =>
                        setSplitEntries((prev) =>
                          prev.map((x, idx) => (idx === i ? { ...x, amount: Number(e.target.value) } : x))
                        )
                      }
                      className="w-32 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num text-xs min-h-[40px]"
                    />
                    {splitEntries.length > 2 && (
                      <button
                        type="button"
                        onClick={() => setSplitEntries((prev) => prev.filter((_, idx) => idx !== i))}
                        className="p-2 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Amount Received (partial allowed)
                  </span>
                  <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-900 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => handleCurrencyToggle('USD')}
                      className={`px-3 py-1 rounded-lg cursor-pointer transition-colors ${
                        inputCurrency === 'USD'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      USD
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCurrencyToggle('SLSH')}
                      className={`px-3 py-1 rounded-lg cursor-pointer transition-colors ${
                        inputCurrency === 'SLSH'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      SLSH
                    </button>
                  </div>
                </div>
                <div className="relative">
                  {inputCurrency === 'USD' ? (
                    <DollarSign className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  ) : (
                    <span className="text-[11px] font-bold text-slate-400 absolute left-3 top-1/2 -translate-y-1/2">
                      SL
                    </span>
                  )}
                  <input
                    type="number"
                    min={0}
                    step={inputCurrency === 'USD' ? '0.01' : '100'}
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    className="w-full pl-9 pr-3 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num text-lg font-bold min-h-[48px]"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAmountFromUSD(totals.balance)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 font-bold cursor-pointer"
                    >
                      Full Bill
                    </button>
                    <button
                      type="button"
                      onClick={() => setAmountFromUSD(totals.balance / 2)}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
                    >
                      50%
                    </button>
                    <button
                      type="button"
                      onClick={() => setAmountFromUSD(totals.balance / 4)}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
                    >
                      25%
                    </button>
                  </div>
                  <span className="font-mono-num text-slate-500">
                    = {inputCurrency === 'USD'
                      ? formatMoney(displayEnteredUSD, 'SLSH', exchangeRate)
                      : formatMoney(displayEnteredUSD, 'USD', exchangeRate)}
                  </span>
                </div>
              </div>
            )}

            {/* Status Hint: Partial vs Full Settlement */}
            <div className="rounded-xl bg-slate-100 dark:bg-slate-900/80 px-3.5 py-2.5 flex items-center justify-between text-xs font-mono-num">
              {changeUSD > 0.01 ? (
                <>
                  <span className="font-sans font-semibold text-emerald-600 dark:text-emerald-400">
                    Change to Return
                  </span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">
                    {formatMoney(changeUSD, 'USD', exchangeRate)} ({formatMoney(changeUSD, 'SLSH', exchangeRate)})
                  </span>
                </>
              ) : stillDueUSD > 0.01 ? (
                <>
                  <span className="font-sans font-semibold text-amber-600 dark:text-amber-400">
                    Partial · Remaining After Payment
                  </span>
                  <span className="font-bold text-amber-600 dark:text-amber-400">
                    {formatMoney(stillDueUSD, 'USD', exchangeRate)}
                  </span>
                </>
              ) : (
                <>
                  <span className="font-sans font-semibold text-emerald-600 dark:text-emerald-400">
                    Full Payment
                  </span>
                  <span className="font-sans font-semibold text-slate-600 dark:text-slate-300">
                    {table ? 'Releases table when all orders paid' : 'Marks order as paid'}
                  </span>
                </>
              )}
            </div>

            {paymentError && (
              <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{paymentError}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={handlePrintPreliminaryBill}
                className="sm:w-auto px-5 py-3.5 rounded-2xl border-2 border-amber-500/70 bg-amber-50 dark:bg-amber-950/35 hover:bg-amber-100 dark:hover:bg-amber-950/55 text-amber-800 dark:text-amber-200 text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer min-h-[48px] whitespace-nowrap"
              >
                <Printer className="w-4 h-4" />
                <span>PRINT BILL</span>
              </button>
              <button
                type="button"
                onClick={handleConfirmPayment}
                disabled={!activeShiftOpen || unpaidOrders.length === 0}
                className="flex-1 btn-pos-gradient py-3.5 rounded-2xl text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-h-[48px]"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {stillDueUSD > 0.01
                    ? `Record Partial Payment (${formatMoney(displayEnteredUSD, 'USD', exchangeRate)})`
                    : `Confirm Full Payment (${formatMoney(Math.min(displayEnteredUSD, totals.balance), 'USD', exchangeRate)})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
