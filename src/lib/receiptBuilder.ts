import {
  Customer,
  DEFAULT_RECEIPT_CONFIG,
  DEFAULT_RECEIPT_FIELDS,
  IssuedReceipt,
  Order,
  OrderItem,
  ReceiptConfig,
  ReceiptPaperSize,
  ReceiptTemplateId,
  RestaurantSettings,
  RestaurantTable,
} from '../types/pos';

export function getEffectiveReceiptConfig(settings: RestaurantSettings): ReceiptConfig {
  const raw = settings.receiptConfig;
  if (!raw) {
    return { ...DEFAULT_RECEIPT_CONFIG, fields: { ...DEFAULT_RECEIPT_FIELDS } };
  }
  return {
    ...DEFAULT_RECEIPT_CONFIG,
    ...raw,
    fields: {
      ...DEFAULT_RECEIPT_FIELDS,
      ...(raw.fields || {}),
    },
  };
}

export function formatReceiptNumber(seq: number): string {
  const year = new Date().getFullYear();
  return `REC-${year}-${String(seq).padStart(4, '0')}`;
}

export function formatBillNumber(seq: number): string {
  const year = new Date().getFullYear();
  return `BILL-${year}-${String(seq).padStart(4, '0')}`;
}

export function generateTransactionId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const ts = Date.now().toString(36).toUpperCase().slice(-5);
  let rand = '';
  for (let i = 0; i < 4; i++) {
    rand += chars[Math.floor(Math.random() * chars.length)];
  }
  return `TXN-${ts}${rand}`;
}

export function generateQrVerifyCode(receiptNumber: string, transactionId: string): string {
  const raw = `${receiptNumber}:${transactionId}`;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const code = Math.abs(h).toString(36).toUpperCase().padStart(6, '0').slice(0, 6);
  return `VRF-${code}`;
}

/**
 * Generates an opaque verification payload that NEVER exposes sensitive customer
 * details (phone, address, email, or notes) to public scanners.
 */
export function buildSafeQrPayload(receipt: IssuedReceipt): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/?verifyReceipt=${encodeURIComponent(receipt.receiptNumber)}&tx=${encodeURIComponent(
    receipt.transactionId
  )}&code=${encodeURIComponent(receipt.qrVerifyCode)}`;
}

export function getTemplateFooter(config: ReceiptConfig, templateId: ReceiptTemplateId, fallback: string): string {
  if (templateId === 'steakhouse') return config.steakhouseFooter || fallback;
  if (templateId === 'hotel') return config.hotelFooter || fallback;
  return config.modernFooter || fallback;
}

export function buildIssuedReceiptFromOrders(
  orders: Order[],
  settings: RestaurantSettings,
  options: {
    customer?: Customer | null;
    table?: RestaurantTable | null;
    cashierName?: string;
    receiptNumber?: string;
    transactionId?: string;
    templateOverride?: ReceiptTemplateId;
    paperSizeOverride?: ReceiptPaperSize;
    isPreliminary?: boolean;
    billType?: 'preliminary' | 'final';
  } = {}
): IssuedReceipt {
  const config = getEffectiveReceiptConfig(settings);
  const sorted = [...orders].sort((a, b) => {
    if (Boolean(a.isExtraOrder) !== Boolean(b.isExtraOrder)) return a.isExtraOrder ? 1 : -1;
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  });
  const primary = sorted[0];

  const isPreliminary = Boolean(
    options.isPreliminary || options.billType === 'preliminary'
  );
  const billType: 'preliminary' | 'final' = isPreliminary ? 'preliminary' : 'final';

  const templateId: ReceiptTemplateId =
    options.templateOverride ||
    (!isPreliminary ? primary?.receiptTemplate : undefined) ||
    config.defaultTemplate ||
    'steakhouse';
  const paperSize: ReceiptPaperSize =
    options.paperSizeOverride ||
    (!isPreliminary ? primary?.receiptPaperSize : undefined) ||
    config.paperSize ||
    '80mm';

  const fallbackSeq = String(primary?.orderNumber || '0000')
    .replace(/\D/g, '')
    .slice(-4)
    .padStart(4, '0');
  const receiptNumber =
    options.receiptNumber ||
    (isPreliminary
      ? `BILL-${new Date().getFullYear()}-${fallbackSeq}`
      : primary?.receiptNumber || `REC-${new Date().getFullYear()}-${fallbackSeq}`);
  const transactionId =
    options.transactionId ||
    (isPreliminary ? `PROV-${Date.now().toString(36).toUpperCase().slice(-6)}` : primary?.transactionId || generateTransactionId());
  const qrVerifyCode =
    !isPreliminary && primary?.qrVerifyCode
      ? primary.qrVerifyCode
      : generateQrVerifyCode(receiptNumber, transactionId);

  const regularItems: OrderItem[] = [];
  const extraItems: OrderItem[] = [];
  sorted.forEach((o) => {
    o.items.forEach((it) => {
      const decorated: OrderItem = {
        ...it,
        name: o.isExtraOrder && !it.name.startsWith('[EXTRA]') ? `[EXTRA] ${it.name}` : it.name,
      };
      if (o.isExtraOrder) extraItems.push(decorated);
      else regularItems.push(decorated);
    });
  });

  const foodDrinksTotal = Number(
    regularItems.reduce((s, it) => s + it.unitPrice * it.qty, 0).toFixed(2)
  );
  const extraOrdersTotal = Number(
    extraItems.reduce((s, it) => s + it.unitPrice * it.qty, 0).toFixed(2)
  );
  const subtotal = Number(sorted.reduce((s, o) => s + o.subtotal, 0).toFixed(2));
  const tax = Number(sorted.reduce((s, o) => s + o.tax, 0).toFixed(2));
  const discount = Number(sorted.reduce((s, o) => s + o.discount, 0).toFixed(2));
  const rawServiceFee = Number(
    sorted.reduce((s, o) => s + (o.serviceCharge ?? 0), 0).toFixed(2)
  );
  const serviceFee =
    rawServiceFee > 0
      ? rawServiceFee
      : isPreliminary
      ? Number(((subtotal * (config.serviceChargeRate || 0)) / 100).toFixed(2))
      : 0;
  const rawDeliveryFee = Number(
    sorted.reduce((s, o) => s + (o.deliveryFee ?? 0), 0).toFixed(2)
  );
  const deliveryFee =
    rawDeliveryFee > 0
      ? rawDeliveryFee
      : isPreliminary && primary?.orderType === 'delivery'
      ? Number((config.deliveryFee || 0).toFixed(2))
      : 0;
  const tip = Number(sorted.reduce((s, o) => s + (o.tip ?? 0), 0).toFixed(2));
  const total = Number(
    Math.max(0, subtotal + tax + serviceFee + deliveryFee + tip - discount).toFixed(2)
  );
  const paidAmount = Number(sorted.reduce((s, o) => s + o.paidAmount, 0).toFixed(2));
  const balanceDue = Number(Math.max(0, total - paidAmount).toFixed(2));

  const status: 'paid' | 'partial' | 'unpaid' =
    balanceDue <= 0.01 && total > 0 && !isPreliminary
      ? 'paid'
      : paidAmount > 0.01
      ? 'partial'
      : 'unpaid';

  const cust = options.customer;
  const partySize = primary?.partySize || options.table?.seats || 2;
  const cashierName = options.cashierName || primary?.cashierName || 'Cashier';

  return {
    id: `${isPreliminary ? 'bill' : 'rcp'}-${receiptNumber}-${Date.now()}`,
    receiptNumber,
    transactionId,
    qrVerifyCode,
    templateId,
    paperSize,
    customPaperWidthMm: config.customPaperWidthMm,
    customPaperHeightMm: config.customPaperHeightMm,
    orderIds: sorted.map((o) => o.id),
    orderNumbers: sorted.map((o) => o.orderNumber),
    orderType: primary?.orderType || 'dine-in',
    tableNumber: primary?.tableNumber || options.table?.number || null,
    partySize,
    waiterName: primary?.waiterName || 'Staff',
    cashierName,
    customerId: cust?.id || primary?.customerId || null,
    customerName: cust?.name || primary?.customerName || 'Walk-in Guest',
    customerPhone: cust?.phone || '',
    items: [...regularItems, ...extraItems],
    foodDrinksTotal,
    extraOrdersTotal,
    subtotal,
    serviceFee,
    taxRate: settings.taxRate,
    tax,
    discount,
    deliveryFee,
    tip,
    total,
    paidAmount,
    balanceDue,
    paymentMethod: isPreliminary ? undefined : primary?.paymentMethod,
    splitPayments: isPreliminary ? undefined : primary?.splitPayments,
    currency: settings.currency,
    exchangeRate: settings.exchangeRate,
    status,
    isPreliminary,
    billType,
    restaurantSnapshot: {
      name: settings.restaurantName || 'HAMDAAN RESTAURANT',
      address: settings.location || '',
      phone: settings.phone || '',
      code: config.restaurantCode || 'HR-001',
      logoDataUrl: settings.logoDataUrl || '',
      header: settings.receiptHeader || '',
      footer: getTemplateFooter(config, templateId, settings.receiptFooter),
      warmIvoryPaper: config.warmIvoryPaper,
      showSignature: config.showSignature,
      showQrCode: config.showQrCode,
      fields: { ...config.fields },
    },
    issuedAt: isPreliminary ? new Date().toISOString() : primary?.paidAt || new Date().toISOString(),
  };
}

export type PreviewScenario =
  | 'paid'
  | 'partial'
  | 'unpaid'
  | 'takeaway'
  | 'delivery'
  | 'extra'
  | 'slsh';

export function buildPreviewReceipt(
  settings: RestaurantSettings,
  templateId: ReceiptTemplateId,
  scenario: PreviewScenario
): IssuedReceipt {
  const config = getEffectiveReceiptConfig(settings);
  const sampleRegular: OrderItem[] = [
    {
      id: 'pv-1',
      menuItemId: 'm-1',
      name: 'Grilled Beef Steak',
      station: 'kitchen',
      unitPrice: 18.5,
      qty: 2,
      variantName: 'Medium',
      modifiers: ['Garlic Butter'],
      notes: '',
      completed: true,
      itemStatus: 'ready',
    },
    {
      id: 'pv-2',
      menuItemId: 'm-2',
      name: 'Fresh Mango Juice',
      station: 'barista',
      unitPrice: 3.5,
      qty: 2,
      modifiers: [],
      notes: 'Less ice',
      completed: true,
      itemStatus: 'ready',
    },
  ];
  const sampleExtra: OrderItem[] =
    scenario === 'extra'
      ? [
          {
            id: 'pv-3',
            menuItemId: 'm-3',
            name: '[EXTRA] Chocolate Lava Cake',
            station: 'bakery',
            unitPrice: 6.5,
            qty: 1,
            modifiers: [],
            notes: 'High priority',
            completed: true,
            itemStatus: 'ready',
          },
        ]
      : [];

  const foodDrinksTotal = sampleRegular.reduce((s, it) => s + it.unitPrice * it.qty, 0);
  const extraOrdersTotal = sampleExtra.reduce((s, it) => s + it.unitPrice * it.qty, 0);
  const subtotal = Number((foodDrinksTotal + extraOrdersTotal).toFixed(2));
  const serviceFee = Number(((subtotal * (config.serviceChargeRate || 5)) / 100).toFixed(2));
  const tax = Number(((subtotal * settings.taxRate) / 100).toFixed(2));
  const discount = scenario === 'paid' || scenario === 'extra' ? 2 : 0;
  const deliveryFee = scenario === 'delivery' ? config.deliveryFee || 2.5 : 0;
  const tip = scenario === 'paid' || scenario === 'extra' ? 4 : 0;
  const total = Number(Math.max(0, subtotal + serviceFee + tax + deliveryFee + tip - discount).toFixed(2));
  const paidAmount =
    scenario === 'unpaid' ? 0 : scenario === 'partial' ? Number((total * 0.5).toFixed(2)) : total;
  const balanceDue = Number(Math.max(0, total - paidAmount).toFixed(2));

  const receiptNumber = `REC-${new Date().getFullYear()}-0042`;
  const transactionId = 'TXN-PREVIEW42';

  return {
    id: `preview-${templateId}-${scenario}`,
    receiptNumber,
    transactionId,
    qrVerifyCode: generateQrVerifyCode(receiptNumber, transactionId),
    templateId,
    paperSize: config.paperSize,
    customPaperWidthMm: config.customPaperWidthMm,
    customPaperHeightMm: config.customPaperHeightMm,
    orderIds: ['preview-ord-1'],
    orderNumbers: scenario === 'extra' ? ['ORD-1042', 'ORD-1042-EX1'] : ['ORD-1042'],
    orderType: scenario === 'takeaway' ? 'takeaway' : scenario === 'delivery' ? 'delivery' : 'dine-in',
    tableNumber: scenario === 'takeaway' || scenario === 'delivery' ? null : 'T-04',
    partySize: 4,
    waiterName: 'Abdi Omar',
    cashierName: 'Yusuf Ali',
    customerId: 'preview-cust',
    customerName: 'Amina Hassan',
    customerPhone: '+252 63 400 1122',
    items: [...sampleRegular, ...sampleExtra],
    foodDrinksTotal,
    extraOrdersTotal,
    subtotal,
    serviceFee,
    taxRate: settings.taxRate,
    tax,
    discount,
    deliveryFee,
    tip,
    total,
    paidAmount,
    balanceDue,
    paymentMethod: scenario === 'unpaid' ? undefined : 'zaad',
    currency: scenario === 'slsh' ? 'SLSH' : settings.currency,
    exchangeRate: settings.exchangeRate,
    status: balanceDue <= 0.01 ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid',
    restaurantSnapshot: {
      name: settings.restaurantName || 'HAMDAAN RESTAURANT',
      address: settings.location || 'Downtown Boulevard, Main Branch',
      phone: settings.phone || '+252 63 400 2280',
      code: config.restaurantCode || 'HR-001',
      logoDataUrl: settings.logoDataUrl || '',
      header: settings.receiptHeader || '',
      footer: getTemplateFooter(config, templateId, settings.receiptFooter),
      warmIvoryPaper: config.warmIvoryPaper,
      showSignature: config.showSignature,
      showQrCode: config.showQrCode,
      fields: { ...config.fields },
    },
    issuedAt: new Date().toISOString(),
  };
}
