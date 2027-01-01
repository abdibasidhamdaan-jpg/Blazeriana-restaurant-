import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  ChefHat,
  Clock,
  Coffee,
  CreditCard,
  Croissant,
  ExternalLink,
  Flame,
  Minus,
  Plus,
  Printer,
  Save,
  Search,
  Send,
  Settings2,
  ShoppingCart,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import {
  formatElapsed,
  formatMoney,
  MenuItem,
  Order,
  OrderItem,
  RestaurantTable,
  TableDisplayStatus,
} from '../../types/pos';
import { calculateOrderTotals, validateDiscountAgainstRules } from '../../lib/businessRules';
import { hexToRgba, TABLE_DISPLAY_STATUS_META } from '../../lib/tableDesign';

interface TableLeftCartPanelProps {
  selectedTable: RestaurantTable | null;
  displayStatus: TableDisplayStatus | null;
  unpaidOrders: Order[];
  canPrintBill: boolean;
  canProcessPayments: boolean;
  onOpenDetails: (tb: RestaurantTable) => void;
  onOpenPayment: (tb: RestaurantTable) => void;
  onOpenFullPOS: (tb: RestaurantTable) => void;
  tick: number;
}

function makeSubmissionKey(tableId: string): string {
  return `tbl-${tableId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export const TableLeftCartPanel: React.FC<TableLeftCartPanelProps> = ({
  selectedTable,
  displayStatus,
  unpaidOrders,
  canPrintBill,
  canProcessPayments,
  onOpenDetails,
  onOpenPayment,
  onOpenFullPOS,
  tick,
}) => {
  const {
    state,
    currentStaff,
    openShift,
    createOrder,
    appendItemsToOrder,
    issueReceipt,
    saveTableDraftCart,
    clearTableDraftCart,
    showToast,
    navigate,
  } = usePOS();
  const { settings, categories, menu, customers, businessRules, tableDrafts } = state;

  const [menuPickerOpen, setMenuPickerOpen] = useState(false);
  const [menuSearch, setMenuSearch] = useState('');
  const [menuCat, setMenuCat] = useState<string>('all');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const inFlightKeyRef = useRef<string | null>(null);

  // Per-table local composer hydrated strictly from tableDrafts[selectedTable.id]
  const tableId = selectedTable?.id || '';
  const storedDraft = tableId ? tableDrafts?.[tableId] : undefined;

  const [cart, setCart] = useState<OrderItem[]>([]);
  const [orderNotes, setOrderNotes] = useState('');
  const [discountInput, setDiscountInput] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [submissionKey, setSubmissionKey] = useState('');
  const activeTableIdRef = useRef<string>('');
  const lastHydratedStampRef = useRef<string>('');

  // Reset & hydrate cart strictly for the newly selected table (never mix orders between tables!)
  useEffect(() => {
    setErrorMsg('');
    setEditingNoteId(null);
    if (!tableId) {
      activeTableIdRef.current = '';
      lastHydratedStampRef.current = '';
      setCart([]);
      setOrderNotes('');
      setDiscountInput('');
      setCustomerId('');
      setSubmissionKey('');
      return;
    }
    const stamp = `${tableId}::${storedDraft?.updatedAt || ''}`;
    const switchedTable = activeTableIdRef.current !== tableId;
    if (switchedTable || stamp !== lastHydratedStampRef.current) {
      activeTableIdRef.current = tableId;
      lastHydratedStampRef.current = stamp;
      setCart(Array.isArray(storedDraft?.items) ? storedDraft!.items : []);
      setOrderNotes(typeof storedDraft?.notes === 'string' ? storedDraft!.notes : '');
      setDiscountInput(typeof storedDraft?.discountInput === 'string' ? storedDraft!.discountInput : '');
      setCustomerId(typeof storedDraft?.customerId === 'string' ? storedDraft!.customerId : '');
      setSubmissionKey(storedDraft?.submissionKey || makeSubmissionKey(tableId));
    }
  }, [tableId, storedDraft]);

  const persistDraftForCurrentTable = (next: {
    items?: OrderItem[];
    notes?: string;
    discountInput?: string;
    customerId?: string;
    submissionKey?: string;
  }) => {
    if (!tableId) return;
    const key = next.submissionKey ?? (submissionKey || makeSubmissionKey(tableId));
    if (!submissionKey && !next.submissionKey) setSubmissionKey(key);
    saveTableDraftCart(tableId, {
      items: next.items ?? cart,
      notes: next.notes ?? orderNotes,
      discountInput: next.discountInput ?? discountInput,
      customerId: next.customerId ?? customerId,
      submissionKey: key,
    });
  };

  const lockedByOther =
    Boolean(selectedTable?.assignedWaiterId) &&
    selectedTable?.assignedWaiterId !== currentStaff?.id &&
    !currentStaff?.permissions.canOverrideTableLock;

  const isDisabledTable = Boolean(selectedTable?.disabled || selectedTable?.status === 'out_of_service');

  const primaryOpenOrder = useMemo(
    () => unpaidOrders.find((o) => !o.isExtraOrder) || unpaidOrders[0] || null,
    [unpaidOrders]
  );

  const filteredMenu = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return menu.filter((item) => {
      if (!item.available) return false;
      if (menuCat !== 'all' && item.categoryId !== menuCat) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.description.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [menu, menuCat, menuSearch]);

  const addMenuItemToTableCart = (item: MenuItem) => {
    if (!selectedTable || isDisabledTable || lockedByOther) return;
    const defaultVariant = item.variants[0];
    const unitPrice = Number((item.price + (defaultVariant?.priceDelta ?? 0)).toFixed(2));
    const nextCart = (() => {
      const idx = cart.findIndex(
        (ci) =>
          ci.menuItemId === item.id &&
          ci.variantName === defaultVariant?.name &&
          ci.modifiers.length === 0 &&
          !ci.notes
      );
      if (idx >= 0) {
        return cart.map((ci, i) => (i === idx ? { ...ci, qty: ci.qty + 1 } : ci));
      }
      return [
        ...cart,
        {
          id: `ci-${tableId}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          menuItemId: item.id,
          name: item.name,
          station: item.station,
          unitPrice,
          qty: 1,
          variantName: defaultVariant?.name,
          modifiers: [],
          notes: '',
          completed: false,
          itemStatus: 'pending' as const,
        },
      ];
    })();
    setCart(nextCart);
    persistDraftForCurrentTable({ items: nextCart });
    setErrorMsg('');
  };

  const updateItemQty = (itemId: string, delta: number) => {
    const nextCart = cart
      .map((ci) => (ci.id === itemId ? { ...ci, qty: ci.qty + delta } : ci))
      .filter((ci) => ci.qty > 0);
    setCart(nextCart);
    persistDraftForCurrentTable({ items: nextCart });
  };

  const updateItemNote = (itemId: string, note: string) => {
    const nextCart = cart.map((ci) => (ci.id === itemId ? { ...ci, notes: note } : ci));
    setCart(nextCart);
    persistDraftForCurrentTable({ items: nextCart });
  };

  const removeItem = (itemId: string) => {
    const nextCart = cart.filter((ci) => ci.id !== itemId);
    setCart(nextCart);
    persistDraftForCurrentTable({ items: nextCart });
  };

  // Combine sent open order totals + draft cart totals clearly
  const sentSubtotal = useMemo(
    () => unpaidOrders.reduce((s, o) => s + (o.subtotal || 0), 0),
    [unpaidOrders]
  );
  const sentTax = useMemo(() => unpaidOrders.reduce((s, o) => s + (o.tax || 0), 0), [unpaidOrders]);
  const sentDiscount = useMemo(
    () => unpaidOrders.reduce((s, o) => s + (o.discount || 0), 0),
    [unpaidOrders]
  );
  const sentTotal = useMemo(
    () => unpaidOrders.reduce((s, o) => s + Math.max(0, o.total - o.paidAmount), 0),
    [unpaidOrders]
  );

  const draftSubtotal = useMemo(() => cart.reduce((s, i) => s + i.unitPrice * i.qty, 0), [cart]);
  const rawDiscount = useMemo(
    () => (currentStaff?.permissions.canApplyDiscounts ? Math.max(0, Number(discountInput) || 0) : 0),
    [discountInput, currentStaff]
  );
  const discountValidation = useMemo(
    () => validateDiscountAgainstRules(rawDiscount, draftSubtotal, currentStaff?.role, businessRules),
    [rawDiscount, draftSubtotal, currentStaff?.role, businessRules]
  );
  const draftTotals = useMemo(
    () =>
      calculateOrderTotals(
        {
          subtotal: draftSubtotal,
          taxRate: settings.taxRate,
          discount: discountValidation.appliedAmount,
          orderType: 'dine-in',
        },
        businessRules
      ),
    [draftSubtotal, settings.taxRate, discountValidation.appliedAmount, businessRules]
  );

  const displaySubtotal = Number((sentSubtotal + draftSubtotal).toFixed(2));
  const displayDiscount = Number((sentDiscount + draftTotals.discount).toFixed(2));
  const displayTax = Number((sentTax + draftTotals.tax).toFixed(2));
  const displayGrandTotal = Number((sentTotal + draftTotals.total).toFixed(2));

  const handleSaveDraft = () => {
    if (!selectedTable) {
      showToast('Select a table first.', 'error');
      return;
    }
    persistDraftForCurrentTable({ items: cart, notes: orderNotes, discountInput, customerId });
    showToast(`Saved draft order for ${selectedTable.number} across all devices`, 'success');
  };

  const handleSendOrder = () => {
    if (!selectedTable || submitting) return;
    if (isDisabledTable) {
      setErrorMsg(`${selectedTable.number} is disabled. Enable it before taking orders.`);
      return;
    }
    if (lockedByOther) {
      setErrorMsg(`Locked by ${selectedTable.assignedWaiterName}. Ask Admin to override.`);
      return;
    }
    if (cart.length === 0) {
      setErrorMsg('Add at least one item to the cart before sending.');
      return;
    }

    const activeKey = submissionKey || makeSubmissionKey(selectedTable.id);
    if (inFlightKeyRef.current === activeKey) return;
    inFlightKeyRef.current = activeKey;

    setSubmitting(true);
    setErrorMsg('');
    try {
      let res: { ok: boolean; error?: string; order?: unknown };
      if (primaryOpenOrder) {
        res = appendItemsToOrder(primaryOpenOrder.id, cart, orderNotes);
      } else {
        const cust = customers.find((c) => c.id === customerId);
        res = createOrder({
          orderType: 'dine-in',
          tableId: selectedTable.id,
          customerId: cust?.id ?? null,
          customerName: cust?.name ?? null,
          items: cart,
          notes: orderNotes,
          discount: draftTotals.discount,
          idempotencyKey: activeKey,
        });
      }

      if (!res.ok || !res.order) {
        setErrorMsg(res.error || 'Could not send order. Cart preserved safely.');
        return;
      }

      clearTableDraftCart(selectedTable.id);
      const nextKey = makeSubmissionKey(selectedTable.id);
      setCart([]);
      setOrderNotes('');
      setDiscountInput('');
      setCustomerId('');
      setSubmissionKey(nextKey);
      setMenuPickerOpen(false);
    } catch {
      setErrorMsg('Unexpected error sending order. Your cart items are still safe.');
    } finally {
      inFlightKeyRef.current = null;
      setSubmitting(false);
    }
  };

  const handlePrintBill = () => {
    if (!selectedTable || unpaidOrders.length === 0) return;
    const cust = primaryOpenOrder?.customerId
      ? customers.find((c) => c.id === primaryOpenOrder.customerId) || null
      : null;
    issueReceipt(unpaidOrders, {
      customer: cust,
      table: selectedTable,
      billType: 'preliminary',
      persistHistory: true,
      openModal: true,
      autoPrint: true,
    });
  };

  const statusMeta = displayStatus ? TABLE_DISPLAY_STATUS_META[displayStatus] : null;
  void tick;

  const stationIcon = (station: MenuItem['station']) => {
    if (station === 'barista') return <Coffee className="w-3 h-3 text-rose-400 shrink-0" />;
    if (station === 'bakery') return <Croissant className="w-3 h-3 text-amber-400 shrink-0" />;
    return <ChefHat className="w-3 h-3 text-blue-400 shrink-0" />;
  };

  return (
    <aside
      data-testid="left-order-cart"
      className="w-full md:w-[340px] lg:w-[365px] xl:w-[390px] shrink-0 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D162B] shadow-lg flex flex-col overflow-hidden md:sticky md:top-16 md:max-h-[calc(100vh-5.2rem)]"
    >
      {/* Header: Active Table Banner */}
      <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#111C35] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <ShoppingCart className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="font-display font-bold text-sm leading-tight truncate flex items-center gap-1.5">
                <span>{selectedTable ? selectedTable.number : 'Order Cart'}</span>
                {selectedTable && statusMeta && (
                  <span
                    style={{
                      backgroundColor: hexToRgba(statusMeta.color, 0.16),
                      color: statusMeta.color,
                    }}
                    className="px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase shrink-0"
                  >
                    {statusMeta.label}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate flex items-center gap-1.5">
                {selectedTable ? (
                  <>
                    <span>{selectedTable.section}</span>
                    <span>·</span>
                    <span>{selectedTable.seats} seats</span>
                    {selectedTable.openedAt && (
                      <>
                        <span>·</span>
                        <span className="inline-flex items-center gap-0.5 font-mono-num">
                          <Clock className="w-2.5 h-2.5" />
                          {formatElapsed(selectedTable.openedAt)}
                        </span>
                      </>
                    )}
                  </>
                ) : (
                  <span>Tap any table on the right</span>
                )}
              </div>
            </div>
          </div>

          {selectedTable && (
            <button
              type="button"
              onClick={() => onOpenDetails(selectedTable)}
              title="Table Details, Waiter, Transfer, Merge & Admin Edit"
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
            >
              <Settings2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Quick Menu Toggle + Full POS Link */}
        {selectedTable && !isDisabledTable && !lockedByOther && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMenuPickerOpen((v) => !v)}
              className={`flex-1 py-2 px-3 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1.5 border cursor-pointer transition-colors ${
                menuPickerOpen
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-blue-500/60'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{menuPickerOpen ? 'Hide Menu' : 'Add Items'}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenFullPOS(selectedTable)}
              className="py-2 px-3 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-500/60 cursor-pointer whitespace-nowrap"
              title="Open full menu catalog"
            >
              <ExternalLink className="w-3 h-3" />
              <span>Full Menu</span>
            </button>
          </div>
        )}

        {!openShift && (
          <div className="rounded-xl border border-amber-300/70 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 text-[10.5px] text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 font-medium">
              <AlertTriangle className="w-3 h-3 shrink-0" /> Shift closed
            </span>
            {(currentStaff?.permissions.canProcessPayments || currentStaff?.role === 'admin') && (
              <button
                type="button"
                onClick={() => navigate('cashier')}
                className="font-bold underline cursor-pointer shrink-0"
              >
                Open Shift
              </button>
            )}
          </div>
        )}
      </div>

      {/* Body */}
      {!selectedTable ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400 space-y-2 min-h-[220px]">
          <UtensilsCrossed className="w-9 h-9 opacity-35" />
          <div className="text-sm font-bold text-slate-600 dark:text-slate-300">No Table Selected</div>
          <p className="text-xs">
            Choose any table from <strong className="font-mono-num">T-01</strong> to{' '}
            <strong className="font-mono-num">T-99</strong> on the right to view its orders, add items, print bills, or process payments.
          </p>
        </div>
      ) : isDisabledTable ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400 space-y-2 min-h-[220px]">
          <Ban className="w-9 h-9 text-slate-400 opacity-60" />
          <div className="text-sm font-bold text-slate-600 dark:text-slate-300">
            {selectedTable.number} is Disabled
          </div>
          <p className="text-xs">Admin can re-enable this table from Table Details.</p>
          <button
            type="button"
            onClick={() => onOpenDetails(selectedTable)}
            className="mt-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            Open Table Details
          </button>
        </div>
      ) : (
        <>
          {/* Inline Quick Menu Picker */}
          {menuPickerOpen && (
            <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3 space-y-2 max-h-[250px] flex flex-col">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={menuSearch}
                  onChange={(e) => setMenuSearch(e.target.value)}
                  placeholder="Quick search food & drinks..."
                  className="w-full pl-8 pr-7 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] text-xs"
                />
                {menuSearch && (
                  <button
                    type="button"
                    onClick={() => setMenuSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5 pos-scroll">
                <button
                  type="button"
                  onClick={() => setMenuCat('all')}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold whitespace-nowrap cursor-pointer ${
                    menuCat === 'all' ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-500'
                  }`}
                >
                  All
                </button>
                {categories.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setMenuCat(c.id)}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold whitespace-nowrap cursor-pointer ${
                      menuCat === c.id ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-500'
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
              <div className="flex-1 overflow-y-auto pos-scroll space-y-1 pr-0.5">
                {filteredMenu.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => addMenuItemToTableCart(item)}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111C35] border border-slate-200 dark:border-slate-700 hover:border-blue-500 flex items-center justify-between gap-2 cursor-pointer transition-colors"
                  >
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium min-w-0">
                      {stationIcon(item.station)}
                      <span className="truncate">{item.name}</span>
                    </span>
                    <span className="font-mono-num text-[11px] font-bold text-blue-600 dark:text-blue-400 shrink-0">
                      {formatMoney(item.price, settings.currency, settings.exchangeRate)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Scrollable Sent Orders + New Draft Cart Items */}
          <div className="flex-1 overflow-y-auto pos-scroll p-3 space-y-3 min-h-[160px]">
            {/* Sent Open Orders */}
            {unpaidOrders.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                  <span>Active Sent Orders ({unpaidOrders.length})</span>
                  <span className="font-mono-num text-orange-500">
                    {formatMoney(sentTotal, settings.currency, settings.exchangeRate)}
                  </span>
                </div>
                {unpaidOrders.map((ord) => (
                  <div
                    key={ord.id}
                    className={`rounded-xl border p-2.5 space-y-1.5 text-[11px] ${
                      ord.isExtraOrder
                        ? 'border-rose-300 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/20'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#111C35]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 font-bold">
                      <span className="font-mono-num inline-flex items-center gap-1">
                        {ord.orderNumber}
                        {ord.isExtraOrder && <Flame className="w-3 h-3 text-rose-500" />}
                      </span>
                      <span className="uppercase text-[9px] px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {ord.status.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="space-y-0.5">
                      {ord.items.map((it) => (
                        <div key={it.id} className="flex justify-between gap-2 text-[11px]">
                          <span className="truncate text-slate-600 dark:text-slate-300">
                            <span className="font-mono-num font-bold">{it.qty}×</span> {it.name}
                          </span>
                          <span className="font-mono-num text-slate-500 shrink-0">
                            {formatMoney(it.unitPrice * it.qty, settings.currency, settings.exchangeRate)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* New Draft Cart Items */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                <span>New Cart Items ({cart.reduce((s, i) => s + i.qty, 0)})</span>
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCart([]);
                      clearTableDraftCart(selectedTable.id);
                    }}
                    className="text-rose-500 hover:underline font-bold cursor-pointer normal-case"
                  >
                    Clear
                  </button>
                )}
              </div>
              {cart.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 py-5 px-3 text-center text-[11px] text-slate-400">
                  {unpaidOrders.length > 0
                    ? 'Tap "Add Items" to append an extra order to this table.'
                    : 'No unsent items yet. Tap "Add Items" or "Full Menu".'}
                </div>
              ) : (
                cart.map((ci) => (
                  <div
                    key={ci.id}
                    className="rounded-xl border border-blue-200/80 dark:border-blue-900/50 bg-blue-50/40 dark:bg-blue-950/20 p-2.5 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{ci.name}</div>
                        <div className="text-[10px] text-slate-500 capitalize">
                          {ci.station}
                          {ci.variantName ? ` · ${ci.variantName}` : ''}
                        </div>
                        {editingNoteId === ci.id ? (
                          <input
                            autoFocus
                            value={ci.notes}
                            onChange={(e) => updateItemNote(ci.id, e.target.value)}
                            onBlur={() => setEditingNoteId(null)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') setEditingNoteId(null);
                            }}
                            placeholder="Item note..."
                            className="mt-1 w-full px-2 py-0.5 rounded border border-blue-400 bg-white dark:bg-slate-900 text-[10.5px]"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => setEditingNoteId(ci.id)}
                            className="text-[10px] text-blue-600 dark:text-blue-400 hover:underline mt-0.5 cursor-pointer"
                          >
                            {ci.notes ? `Note: ${ci.notes}` : '+ Add note'}
                          </button>
                        )}
                      </div>
                      <span className="font-mono-num text-xs font-bold shrink-0">
                        {formatMoney(ci.unitPrice * ci.qty, settings.currency, settings.exchangeRate)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
                        <button
                          type="button"
                          onClick={() => updateItemQty(ci.id, -1)}
                          className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="font-mono-num text-xs font-bold w-6 text-center">{ci.qty}</span>
                        <button
                          type="button"
                          onClick={() => updateItemQty(ci.id, 1)}
                          className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeItem(ci.id)}
                        className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        title="Remove item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Footer: Totals + 4 Clear Buttons */}
          <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#111C35] space-y-2.5">
            {cart.length > 0 && (
              <input
                type="text"
                value={orderNotes}
                onChange={(e) => {
                  setOrderNotes(e.target.value);
                  persistDraftForCurrentTable({ notes: e.target.value });
                }}
                placeholder="Order note for kitchen..."
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
              />
            )}

            <div className="space-y-1 text-[11px]">
              <div className="flex justify-between">
                <span className="text-slate-500">Subtotal</span>
                <span className="font-mono-num font-semibold">
                  {formatMoney(displaySubtotal, settings.currency, settings.exchangeRate)}
                </span>
              </div>
              {currentStaff?.permissions.canApplyDiscounts && cart.length > 0 ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Discount (USD)</span>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={discountInput}
                    onChange={(e) => {
                      setDiscountInput(e.target.value);
                      persistDraftForCurrentTable({ discountInput: e.target.value });
                    }}
                    placeholder="0.00"
                    className="w-20 text-right font-mono-num px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                  />
                </div>
              ) : displayDiscount > 0 ? (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                  <span>Discount</span>
                  <span className="font-mono-num font-semibold">
                    -{formatMoney(displayDiscount, settings.currency, settings.exchangeRate)}
                  </span>
                </div>
              ) : null}
              <div className="flex justify-between">
                <span className="text-slate-500">Tax ({settings.taxRate}%)</span>
                <span className="font-mono-num font-semibold">
                  {formatMoney(displayTax, settings.currency, settings.exchangeRate)}
                </span>
              </div>
              <div className="flex justify-between items-baseline pt-1.5 border-t border-slate-200 dark:border-slate-700">
                <span className="font-display font-bold text-xs">Grand Total</span>
                <span className="font-mono-num font-extrabold text-base text-blue-600 dark:text-blue-400">
                  {formatMoney(displayGrandTotal, settings.currency, settings.exchangeRate)}
                </span>
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-2.5 py-1.5 text-[10.5px] font-medium text-rose-700 dark:text-rose-300">
                {errorMsg}
              </div>
            )}

            {/* 4 Required Clear Action Buttons */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={handleSendOrder}
                disabled={cart.length === 0 || submitting || lockedByOther}
                className={`py-2.5 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  primaryOpenOrder
                    ? 'bg-gradient-to-r from-rose-600 to-orange-500 text-white'
                    : 'btn-pos-gradient'
                }`}
              >
                {primaryOpenOrder ? <Flame className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
                <span>{submitting ? 'Sending...' : primaryOpenOrder ? 'Send Extra' : 'Send Order'}</span>
              </button>

              <button
                type="button"
                onClick={handleSaveDraft}
                disabled={cart.length === 0 || lockedByOther}
                className="py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-45"
              >
                <Save className="w-3.5 h-3.5 text-blue-500" />
                <span>Save Order</span>
              </button>

              <button
                type="button"
                onClick={handlePrintBill}
                disabled={unpaidOrders.length === 0 || !canPrintBill}
                className="py-2.5 rounded-xl border border-amber-400/70 bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-200 hover:bg-amber-100 text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Bill</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenPayment(selectedTable)}
                disabled={unpaidOrders.length === 0 || !canProcessPayments}
                className="py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>Payment</span>
              </button>
            </div>
          </div>
        </>
      )}
    </aside>
  );
};
