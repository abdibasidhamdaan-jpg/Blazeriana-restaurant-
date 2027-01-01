import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChefHat,
  Coffee,
  Croissant,
  Flame,
  Minus,
  Plus,
  Save,
  Search,
  Send,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { t } from '../../lib/i18n';
import { clearDraftCart, loadDraftCart, saveDraftCart } from '../../lib/persistence';
import {
  formatMoney,
  MenuItem,
  OrderItem,
  OrderType,
  ProductVariant,
} from '../../types/pos';
import { calculateOrderTotals, validateDiscountAgainstRules } from '../../lib/businessRules';

export const POSOrderingScreen: React.FC = () => {
  const {
    state,
    currentStaff,
    selectedTableId,
    setSelectedTableId,
    openShift,
    createOrder,
    appendItemsToOrder,
    saveTableDraftCart,
    clearTableDraftCart,
    navigate,
    showToast,
  } = usePOS();
  const { settings, categories, menu, tables, orders, customers, businessRules, tableDrafts } = state;

  const [initialDraft] = useState(() => loadDraftCart());
  const [orderType, setOrderType] = useState<OrderType>(() => initialDraft?.orderType || 'dine-in');
  const [activeCat, setActiveCat] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<OrderItem[]>(() => {
    if ((initialDraft?.orderType || 'dine-in') === 'dine-in' && selectedTableId) {
      return tableDrafts?.[selectedTableId]?.items || [];
    }
    return initialDraft?.cart || [];
  });
  const [orderNotes, setOrderNotes] = useState(() => {
    if ((initialDraft?.orderType || 'dine-in') === 'dine-in' && selectedTableId) {
      return tableDrafts?.[selectedTableId]?.notes || '';
    }
    return initialDraft?.orderNotes || '';
  });
  const [discountInput, setDiscountInput] = useState(() => {
    if ((initialDraft?.orderType || 'dine-in') === 'dine-in' && selectedTableId) {
      return tableDrafts?.[selectedTableId]?.discountInput || '';
    }
    return initialDraft?.discountInput || '';
  });
  const [deliveryAddress, setDeliveryAddress] = useState(() => initialDraft?.deliveryAddress || '');
  const [customerId, setCustomerId] = useState(() => {
    if ((initialDraft?.orderType || 'dine-in') === 'dine-in' && selectedTableId) {
      return tableDrafts?.[selectedTableId]?.customerId || '';
    }
    return initialDraft?.customerId || '';
  });
  const [submissionKey, setSubmissionKey] = useState(() => {
    if ((initialDraft?.orderType || 'dine-in') === 'dine-in' && selectedTableId) {
      return (
        tableDrafts?.[selectedTableId]?.submissionKey ||
        `draft-${selectedTableId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      );
    }
    return `ord-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  });
  const [loadedTableId, setLoadedTableId] = useState<string | null>(() =>
    (initialDraft?.orderType || 'dine-in') === 'dine-in' ? selectedTableId : null
  );

  // Isolate cart when switching dine-in tables so orders never mix between tables
  useEffect(() => {
    if (orderType !== 'dine-in') return;
    if (loadedTableId === selectedTableId) return;
    if (selectedTableId) {
      const existing = tableDrafts?.[selectedTableId];
      setCart(existing?.items || []);
      setOrderNotes(existing?.notes || '');
      setDiscountInput(existing?.discountInput || '');
      setCustomerId(existing?.customerId || '');
      setSubmissionKey(
        existing?.submissionKey ||
          `draft-${selectedTableId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      );
    } else {
      setCart([]);
      setOrderNotes('');
      setDiscountInput('');
      setCustomerId('');
      setSubmissionKey(`ord-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    }
    setLoadedTableId(selectedTableId);
  }, [orderType, selectedTableId, loadedTableId, tableDrafts]);

  useEffect(() => {
    saveDraftCart({
      orderType,
      cart,
      orderNotes,
      discountInput,
      deliveryAddress,
      customerId,
      selectedTableId,
      updatedAt: Date.now(),
    });
    if (orderType === 'dine-in' && selectedTableId && loadedTableId === selectedTableId) {
      const existing = tableDrafts?.[selectedTableId];
      const sameItems =
        JSON.stringify(existing?.items || []) === JSON.stringify(cart);
      const sameMeta =
        (existing?.notes || '') === orderNotes &&
        (existing?.discountInput || '') === discountInput &&
        (existing?.customerId || '') === customerId &&
        (existing?.submissionKey || '') === submissionKey;
      if (!sameItems || !sameMeta) {
        saveTableDraftCart(selectedTableId, {
          items: cart,
          notes: orderNotes,
          discountInput,
          customerId,
          submissionKey,
        });
      }
    }
  }, [orderType, cart, orderNotes, discountInput, deliveryAddress, customerId, selectedTableId, loadedTableId, submissionKey, saveTableDraftCart, tableDrafts]);
  const [customizeItem, setCustomizeItem] = useState<MenuItem | null>(null);
  const [selectedVariant, setSelectedVariant] = useState<ProductVariant | null>(null);
  const [selectedMods, setSelectedMods] = useState<string[]>([]);
  const [itemNote, setItemNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const selectedTable = useMemo(
    () => tables.find((tb) => tb.id === selectedTableId) || null,
    [tables, selectedTableId]
  );

  const tableOpenOrders = useMemo(
    () =>
      selectedTable
        ? orders.filter(
            (o) =>
              (o.id === selectedTable.currentOrderId ||
                o.tableId === selectedTable.id ||
                o.tableNumber === selectedTable.number) &&
              !['paid', 'cancelled', 'refunded'].includes(o.status)
          )
        : [],
    [selectedTable, orders]
  );

  const existingOpenOrder = useMemo(
    () => tableOpenOrders.find((o) => !o.isExtraOrder) || tableOpenOrders[0],
    [tableOpenOrders]
  );

  const existingExtraOrdersCount = useMemo(
    () => tableOpenOrders.filter((o) => o.isExtraOrder).length,
    [tableOpenOrders]
  );

  const filteredMenu = useMemo(() => {
    return menu.filter((item) => {
      if (!item.available) return false;
      if (activeCat !== 'all' && item.categoryId !== activeCat) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return item.name.toLowerCase().includes(q) || item.description.toLowerCase().includes(q);
      }
      return true;
    });
  }, [menu, activeCat, search]);

  const openProduct = (item: MenuItem) => {
    if (item.variants.length > 0 || item.modifiers.length > 0) {
      setCustomizeItem(item);
      setSelectedVariant(item.variants[0] || null);
      setSelectedMods([]);
      setItemNote('');
    } else {
      addToCart(item, undefined, [], '');
    }
  };

  const addToCart = (item: MenuItem, variant?: ProductVariant, modNames: string[] = [], note = '') => {
    const modPrice = item.modifiers
      .filter((m) => modNames.includes(m.name))
      .reduce((s, m) => s + m.price, 0);
    const unitPrice = Number((item.price + (variant?.priceDelta ?? 0) + modPrice).toFixed(2));
    setCart((prev) => {
      const idx = prev.findIndex(
        (ci) =>
          ci.menuItemId === item.id &&
          ci.variantName === variant?.name &&
          ci.modifiers.join('|') === modNames.join('|') &&
          ci.notes === note
      );
      if (idx >= 0) {
        return prev.map((ci, i) => (i === idx ? { ...ci, qty: ci.qty + 1 } : ci));
      }
      return [
        ...prev,
        {
          id: `ci-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          menuItemId: item.id,
          name: item.name,
          station: item.station,
          unitPrice,
          qty: 1,
          variantName: variant?.name,
          modifiers: modNames,
          notes: note,
          completed: false,
          itemStatus: 'pending',
        },
      ];
    });
  };

  const subtotal = useMemo(() => cart.reduce((s, i) => s + i.unitPrice * i.qty, 0), [cart]);
  const rawDiscount = useMemo(
    () => (currentStaff?.permissions.canApplyDiscounts ? Math.max(0, Number(discountInput) || 0) : 0),
    [discountInput, currentStaff]
  );
  const discountValidation = useMemo(
    () => validateDiscountAgainstRules(rawDiscount, subtotal, currentStaff?.role, businessRules),
    [rawDiscount, subtotal, currentStaff?.role, businessRules]
  );
  const computedTotals = useMemo(
    () =>
      calculateOrderTotals(
        {
          subtotal,
          taxRate: settings.taxRate,
          discount: discountValidation.appliedAmount,
          orderType,
        },
        businessRules
      ),
    [subtotal, settings.taxRate, discountValidation.appliedAmount, orderType, businessRules]
  );
  const tax = computedTotals.tax;
  const discount = computedTotals.discount;
  const total = computedTotals.total;

  const handleSubmitOrder = () => {
    if (isSubmitting) return;
    setSubmitError('');

    if (cart.length === 0) {
      const msg = 'Add at least one item to your cart.';
      setSubmitError(msg);
      showToast(msg, 'error');
      return;
    }
    if (orderType === 'dine-in' && !selectedTableId) {
      const msg = 'Please select a table before sending this dine-in order.';
      setSubmitError(msg);
      showToast(msg, 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      let res: { ok: boolean; error?: string; order?: unknown };
      if (existingOpenOrder && orderType === 'dine-in') {
        res = appendItemsToOrder(existingOpenOrder.id, cart, orderNotes);
      } else {
        const cust = customers.find((c) => c.id === customerId);
        res = createOrder({
          orderType,
          tableId: orderType === 'dine-in' ? selectedTableId : null,
          customerId: cust?.id ?? null,
          customerName: cust?.name ?? null,
          deliveryAddress: orderType === 'delivery' ? deliveryAddress : undefined,
          items: cart,
          notes: orderNotes,
          discount,
          idempotencyKey: submissionKey || `ord-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        });
      }

      if (!res.ok || !res.order) {
        const msg = res.error || 'Order could not be saved or sent to the Kitchen. Please try again.';
        setSubmitError(msg);
        showToast(msg, 'error');
        return;
      }

      // Confirmed saved & sent: clear only the temporary composer state (never clear orders/tables)
      clearDraftCart();
      if (orderType === 'dine-in' && selectedTableId) {
        clearTableDraftCart(selectedTableId);
      }
      setCart([]);
      setOrderNotes('');
      setDiscountInput('');
      setDeliveryAddress('');
      setCustomerId('');
      setSubmissionKey(`ord-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
      setSubmitError('');

      // Automatically return to General Tables after confirmed table order submission
      if (orderType === 'dine-in') {
        setSelectedTableId(null);
        navigate('tables');
      }
    } catch {
      const msg = 'Unexpected error while submitting the order. Your cart items were preserved.';
      setSubmitError(msg);
      showToast(msg, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const stationBadge = (station: MenuItem['station']) => {
    if (station === 'barista') return <Coffee className="w-3.5 h-3.5 text-rose-400" />;
    if (station === 'bakery') return <Croissant className="w-3.5 h-3.5 text-amber-400" />;
    return <ChefHat className="w-3.5 h-3.5 text-blue-400" />;
  };

  const handleSaveDraftExplicit = () => {
    if (orderType === 'dine-in' && !selectedTableId) {
      showToast('Select a table first to save this draft order.', 'error');
      return;
    }
    if (orderType === 'dine-in' && selectedTableId) {
      saveTableDraftCart(selectedTableId, {
        items: cart,
        notes: orderNotes,
        discountInput,
        customerId,
        submissionKey,
      });
      showToast(`Draft saved for ${selectedTable?.number || 'table'}.`, 'success');
    } else {
      saveDraftCart({
        orderType,
        cart,
        orderNotes,
        discountInput,
        deliveryAddress,
        customerId,
        selectedTableId,
        updatedAt: Date.now(),
      });
      showToast('Order draft saved.', 'success');
    }
  };

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 max-w-[1600px] w-full mx-auto">
      {/* RIGHT PANEL (visually ordered right on desktop): Menu Catalog */}
      <div className="flex-1 order-2 flex flex-col min-w-0 p-4 sm:p-5 space-y-4">
        {!openShift && (
          <div className="rounded-2xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{t(settings.language, 'shiftRequiredWarning')}</span>
            </div>
            {(currentStaff?.permissions.canProcessPayments || currentStaff?.role === 'admin') && (
              <button
                type="button"
                onClick={() => navigate('cashier')}
                className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 cursor-pointer"
              >
                {t(settings.language, 'openShift')}
              </button>
            )}
          </div>
        )}

        {/* Search + Order type */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search dishes, coffee, mocktails..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/80 dark:bg-slate-800/80 shrink-0">
            {(['dine-in', 'takeaway', 'delivery'] as OrderType[]).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setOrderType(type)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold capitalize whitespace-nowrap cursor-pointer transition-colors ${
                  orderType === type
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {type === 'dine-in' ? t(settings.language, 'dineIn') : t(settings.language, type)}
              </button>
            ))}
          </div>
        </div>

        {/* Category Filter Bar */}
        <div className="flex items-center gap-2 overflow-x-auto pos-scroll pb-1">
          <button
            type="button"
            onClick={() => setActiveCat('all')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
              activeCat === 'all'
                ? 'border-blue-600 bg-blue-600 text-white'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] text-slate-700 dark:text-slate-300'
            }`}
          >
            All Items
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCat(cat.id)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                activeCat === cat.id
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] text-slate-700 dark:text-slate-300'
              }`}
            >
              {cat.imageUrl && (
                <img
                  src={cat.imageUrl}
                  alt=""
                  className="w-4 h-4 rounded object-cover shrink-0"
                />
              )}
              <span>{cat.name}</span>
            </button>
          ))}
        </div>

        {state.customModules.some((m) => m.target === 'pos') && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {state.customModules
              .filter((m) => m.target === 'pos')
              .slice(0, 2)
              .map((mod) => (
                <div
                  key={mod.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] px-3.5 py-2.5 text-xs flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-bold truncate">{mod.title}</div>
                    <div className="text-[11px] text-slate-500 truncate">{mod.description}</div>
                  </div>
                  {mod.actionScreen && (
                    <button
                      type="button"
                      onClick={() => navigate(mod.actionScreen!)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-white shrink-0 cursor-pointer"
                      style={{ backgroundColor: mod.accentColor || '#2563EB' }}
                    >
                      Open
                    </button>
                  )}
                </div>
              ))}
          </div>
        )}

        {/* Product Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3.5 overflow-y-auto pos-scroll pr-1">
          {filteredMenu.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => openProduct(item)}
              className="group text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-hidden hover:border-blue-500/70 transition-all flex flex-col cursor-pointer shadow-sm"
            >
              <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-900">
                {item.imageUrl ? (
                  <img
                    src={item.imageUrl}
                    alt={item.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className={`w-full h-full bg-gradient-to-br ${item.accentGradient} flex items-center justify-center p-4`}>
                    <span className="text-white/90 font-display font-bold text-center text-sm">
                      {item.name}
                    </span>
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/75 to-transparent" />
                <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between text-[11px] font-semibold text-white">
                  <span className="capitalize inline-flex items-center gap-1">
                    {stationBadge(item.station)}
                    {item.station}
                  </span>
                  <span className="font-mono-num">
                    {formatMoney(item.price, settings.currency, settings.exchangeRate)}
                  </span>
                </div>
              </div>
              <div className="p-3 space-y-1 flex-1 flex flex-col justify-between">
                <div className="font-display font-bold text-sm text-slate-900 dark:text-white line-clamp-2">
                  {item.name}
                </div>
                {(item.variants.length > 0 || item.modifiers.length > 0) && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Options & extras available
                  </div>
                )}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* LEFT PANEL (permanently ordered left on desktop): Cart & Orders */}
      <aside className="order-1 w-full lg:w-[400px] xl:w-[430px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D162B] flex flex-col">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold text-base flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-blue-500" />
              <span>{t(settings.language, 'cartOrders')}</span>
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {currentStaff?.name}
            </span>
          </div>

          {orderType === 'dine-in' && (
            <select
              value={selectedTableId || ''}
              onChange={(e) => setSelectedTableId(e.target.value || null)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-medium"
            >
              <option value="">Select Table...</option>
              {tables.map((tb) => (
                <option key={tb.id} value={tb.id}>
                  {tb.number} · {tb.section} ({tb.status})
                  {tb.assignedWaiterName ? ` — ${tb.assignedWaiterName}` : ''}
                </option>
              ))}
            </select>
          )}

          {orderType === 'delivery' && (
            <input
              type="text"
              value={deliveryAddress}
              onChange={(e) => setDeliveryAddress(e.target.value)}
              placeholder="Delivery address & phone..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
            />
          )}

          <select
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
          >
            <option value="">Walk-in Guest (Optional Customer)</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} (Credit avail: {formatMoney(Math.max(0, c.creditLimit - c.balance), settings.currency, settings.exchangeRate)})
              </option>
            ))}
          </select>

          {existingOpenOrder && orderType === 'dine-in' && (
            <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/45 px-3 py-2.5 text-xs text-rose-800 dark:text-rose-200 space-y-1">
              <div className="flex items-center justify-between gap-2 font-bold">
                <span className="inline-flex items-center gap-1.5 uppercase tracking-wide">
                  <Flame className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                  EXTRA ORDER · HIGH PRIORITY
                </span>
                <span className="font-mono-num">
                  #{existingExtraOrdersCount + 1}
                </span>
              </div>
              <div className="text-[11px] opacity-90 flex items-center justify-between gap-2">
                <span>Original: {existingOpenOrder.orderNumber} (preserved separately)</span>
                <span className="font-mono-num font-semibold">
                  {formatMoney(
                    tableOpenOrders.reduce((sum, o) => sum + o.total, 0),
                    settings.currency,
                    settings.exchangeRate
                  )}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Cart Items */}
        <div className="flex-1 overflow-y-auto pos-scroll p-4 space-y-2.5 min-h-[180px] max-h-[380px] lg:max-h-none">
          {cart.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 py-12 space-y-2">
              <ShoppingCart className="w-8 h-8 opacity-40" />
              <p className="text-xs">Tap any dish or beverage on the right to add it to this order.</p>
            </div>
          ) : (
            cart.map((ci) => (
              <div
                key={ci.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111C35] p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {ci.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 capitalize">
                      {ci.station}
                      {ci.variantName ? ` · ${ci.variantName}` : ''}
                      {ci.modifiers.length > 0 ? ` · +${ci.modifiers.join(', ')}` : ''}
                    </div>
                    {ci.notes && (
                      <div className="text-[11px] italic text-amber-600 dark:text-amber-400 mt-0.5">
                        Note: {ci.notes}
                      </div>
                    )}
                  </div>
                  <div className="font-mono-num text-sm font-bold shrink-0">
                    {formatMoney(ci.unitPrice * ci.qty, settings.currency, settings.exchangeRate)}
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) =>
                          prev
                            .map((x) => (x.id === ci.id ? { ...x, qty: x.qty - 1 } : x))
                            .filter((x) => x.qty > 0)
                        )
                      }
                      className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono-num text-xs font-bold w-7 text-center">{ci.qty}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) => prev.map((x) => (x.id === ci.id ? { ...x, qty: x.qty + 1 } : x)))
                      }
                      className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCart((prev) => prev.filter((x) => x.id !== ci.id))}
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Totals & Submit */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <input
            type="text"
            value={orderNotes}
            onChange={(e) => setOrderNotes(e.target.value)}
            placeholder="Special instructions / customer notes..."
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
          />

          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">{t(settings.language, 'subtotal')}</span>
              <span className="font-mono-num font-semibold">
                {formatMoney(subtotal, settings.currency, settings.exchangeRate)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">
                {t(settings.language, 'tax')} ({settings.taxRate}% {computedTotals.taxMode === 'inclusive' ? 'incl.' : 'excl.'})
              </span>
              <span className="font-mono-num font-semibold">
                {formatMoney(tax, settings.currency, settings.exchangeRate)}
              </span>
            </div>
            {computedTotals.serviceCharge > 0 && (
              <div className="flex justify-between">
                <span className="text-slate-500">Service ({businessRules.serviceChargeRate}%)</span>
                <span className="font-mono-num font-semibold">
                  {formatMoney(computedTotals.serviceCharge, settings.currency, settings.exchangeRate)}
                </span>
              </div>
            )}
            {computedTotals.deliveryFee > 0 && (
              <div className="flex justify-between">
                <span className="text-slate-500">Delivery Fee</span>
                <span className="font-mono-num font-semibold">
                  {formatMoney(computedTotals.deliveryFee, settings.currency, settings.exchangeRate)}
                </span>
              </div>
            )}
            {computedTotals.roundingAdjustment !== 0 && (
              <div className="flex justify-between text-[11px] text-slate-500">
                <span>Rounding ({businessRules.roundingStep.toFixed(2)})</span>
                <span className="font-mono-num">
                  {computedTotals.roundingAdjustment > 0 ? '+' : ''}
                  {computedTotals.roundingAdjustment.toFixed(2)}
                </span>
              </div>
            )}
            {currentStaff?.permissions.canApplyDiscounts && (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">
                    {t(settings.language, 'discount')} (USD{currentStaff.role !== 'admin' && currentStaff.role !== 'manager' ? ` · max ${businessRules.maxCashierDiscountPercent}%` : ''})
                  </span>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={discountInput}
                    onChange={(e) => setDiscountInput(e.target.value)}
                    placeholder="0.00"
                    className="w-24 text-right font-mono-num px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                </div>
                {!discountValidation.allowed && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400">{discountValidation.reason}</p>
                )}
              </div>
            )}
            <div className="flex justify-between items-baseline pt-2 border-t border-slate-200 dark:border-slate-800">
              <span className="font-display font-bold text-base">{t(settings.language, 'total')}</span>
              <div className="text-right">
                <div className="font-mono-num font-bold text-xl text-blue-600 dark:text-blue-400">
                  {formatMoney(total, settings.currency, settings.exchangeRate)}
                </div>
                <div className="font-mono-num text-[11px] text-slate-400">
                  ≈{' '}
                  {settings.currency === 'USD'
                    ? formatMoney(total, 'SLSH', settings.exchangeRate)
                    : formatMoney(total, 'USD', settings.exchangeRate)}
                </div>
              </div>
            </div>
          </div>

          {submitError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/45 px-3 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleSaveDraftExplicit}
              disabled={cart.length === 0}
              className="col-span-1 py-3 rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save</span>
            </button>
            <button
              type="button"
              onClick={handleSubmitOrder}
              disabled={cart.length === 0 || isSubmitting}
              className={`col-span-2 py-3 rounded-2xl text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-all ${
                existingOpenOrder && orderType === 'dine-in'
                  ? 'bg-gradient-to-r from-rose-600 via-orange-600 to-rose-600 hover:brightness-110 text-white shadow-lg shadow-rose-900/25'
                  : 'btn-pos-gradient'
              }`}
            >
              {existingOpenOrder && orderType === 'dine-in' ? (
                <Flame className="w-4 h-4" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>
                {isSubmitting
                  ? 'Sending...'
                  : existingOpenOrder && orderType === 'dine-in'
                  ? 'Send EXTRA ORDER'
                  : t(settings.language, 'sendOrder')}
              </span>
            </button>
          </div>
        </div>
      </aside>

      {/* Product Customization Modal */}
      {customizeItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display font-bold text-lg">{customizeItem.name}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">{customizeItem.description}</p>
              </div>
              <button type="button" onClick={() => setCustomizeItem(null)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>

            {customizeItem.variants.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Size / Variation</div>
                <div className="grid grid-cols-2 gap-2">
                  {customizeItem.variants.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedVariant(v)}
                      className={`p-2.5 rounded-xl border text-xs font-medium text-left cursor-pointer ${
                        selectedVariant?.id === v.id
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div className="font-semibold">{v.name}</div>
                      <div className="font-mono-num text-[11px] opacity-75">
                        {v.priceDelta === 0
                          ? 'Included'
                          : `${v.priceDelta > 0 ? '+' : ''}${formatMoney(v.priceDelta, settings.currency, settings.exchangeRate)}`}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {customizeItem.modifiers.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Extras & Modifiers</div>
                <div className="space-y-1.5">
                  {customizeItem.modifiers.map((m) => {
                    const checked = selectedMods.includes(m.name);
                    return (
                      <label
                        key={m.id}
                        className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedMods((prev) =>
                                checked ? prev.filter((x) => x !== m.name) : [...prev, m.name]
                              )
                            }
                          />
                          <span className="font-medium">{m.name}</span>
                        </div>
                        <span className="font-mono-num">
                          +{formatMoney(m.price, settings.currency, settings.exchangeRate)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <input
              type="text"
              value={itemNote}
              onChange={(e) => setItemNote(e.target.value)}
              placeholder="Item note (e.g. No onions, extra hot)..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
            />

            <button
              type="button"
              onClick={() => {
                addToCart(customizeItem, selectedVariant || undefined, selectedMods, itemNote);
                setCustomizeItem(null);
              }}
              className="btn-pos-gradient w-full py-3 rounded-xl text-sm font-bold cursor-pointer"
            >
              Add to Order
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
