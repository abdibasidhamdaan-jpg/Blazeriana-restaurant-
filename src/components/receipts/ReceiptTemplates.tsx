import React, { useEffect, useState } from 'react';
import { formatMoney, IssuedReceipt, ReceiptPaperSize, ReceiptTemplateId } from '../../types/pos';
import { generateReceiptQrDataUrl } from '../../lib/receiptExport';

interface ReceiptRendererProps {
  receipt: IssuedReceipt;
  overrideTemplate?: ReceiptTemplateId;
  overridePaperSize?: ReceiptPaperSize;
  compact?: boolean;
}

export const ReceiptQrImage: React.FC<{ receipt: IssuedReceipt; size?: number }> = ({
  receipt,
  size = 112,
}) => {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let mounted = true;
    generateReceiptQrDataUrl(receipt).then((url) => {
      if (mounted) setSrc(url);
    });
    return () => {
      mounted = false;
    };
  }, [receipt.receiptNumber, receipt.transactionId, receipt.qrVerifyCode]);

  if (!src) {
    return (
      <div
        className="mx-auto border border-dashed border-neutral-400 flex items-center justify-center text-[9px] text-neutral-500"
        style={{ width: size, height: size }}
      >
        QR
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={`Verify ${receipt.receiptNumber}`}
      className="mx-auto block bg-white p-1 border border-neutral-200"
      style={{ width: size, height: size }}
    />
  );
};

function getWidthClass(paperSize: ReceiptPaperSize, compact?: boolean): string {
  if (compact) return 'w-full max-w-[300px]';
  switch (paperSize) {
    case '58mm':
      return 'w-full max-w-[235px]';
    case '80mm':
      return 'w-full max-w-[320px]';
    case 'a5':
      return 'w-full max-w-[490px]';
    case 'a4':
      return 'w-full max-w-[640px]';
    case 'custom':
      return 'w-full max-w-[360px]';
  }
}

export const ReceiptRenderer: React.FC<ReceiptRendererProps> = ({
  receipt,
  overrideTemplate,
  overridePaperSize,
  compact = false,
}) => {
  const tpl = overrideTemplate || receipt.templateId;
  const paper = overridePaperSize || receipt.paperSize;
  const snap = receipt.restaurantSnapshot;
  const f = snap.fields;
  const is58 = paper === '58mm' || compact;
  const widthCls = getWidthClass(paper, compact);
  const money = (v: number) => formatMoney(v, 'USD', receipt.exchangeRate);
  const slsh = (v: number) => formatMoney(v, 'SLSH', receipt.exchangeRate);
  const dateStr = new Date(receipt.issuedAt).toLocaleString();
  const isPrelim = Boolean(receipt.isPreliminary || receipt.billType === 'preliminary');
  const isUnpaidOrPartial = isPrelim || receipt.status === 'unpaid' || receipt.status === 'partial';
  const docStatusBanner = isPrelim
    ? receipt.paidAmount > 0.01
      ? 'PRELIMINARY BILL · PAYMENT PENDING'
      : 'PAYMENT PENDING · UNPAID'
    : receipt.status === 'unpaid'
    ? 'PAYMENT PENDING · UNPAID'
    : receipt.status === 'partial'
    ? 'PARTIAL PAYMENT · BALANCE DUE'
    : null;

  /* =========================================================================
     TEMPLATE 1: CLASSIC PREMIUM STEAKHOUSE RECEIPT (Black Oak inspired)
     Warm ivory / white thermal paper, elegant monospace, dotted dividers
  ========================================================================= */
  if (tpl === 'steakhouse') {
    return (
      <div
        className={`${widthCls} mx-auto font-mono-num text-neutral-900 shadow-sm border border-neutral-300/80 ${
          snap.warmIvoryPaper ? 'bg-[#FBF8F1]' : 'bg-white'
        } ${is58 ? 'px-3 py-4 text-[10px]' : 'px-5 py-6 text-[11.5px]'} leading-relaxed`}
      >
        {/* Header */}
        <div className="text-center space-y-1 pb-3">
          {f.logo && snap.logoDataUrl && (
            <img
              src={snap.logoDataUrl}
              alt={snap.name}
              className={`${is58 ? 'w-11 h-11' : 'w-14 h-14'} object-contain mx-auto mb-1.5 grayscale contrast-125`}
            />
          )}
          <div className={`font-bold uppercase tracking-[0.14em] ${is58 ? 'text-sm' : 'text-lg'}`}>
            {snap.name}
          </div>
          {f.address && snap.address && (
            <div className="text-[10px] tracking-wide text-neutral-700">{snap.address}</div>
          )}
          {f.phone && snap.phone && (
            <div className="text-[10px] tracking-wide text-neutral-700">TEL: {snap.phone}</div>
          )}
        </div>

        <div className="border-t border-dotted border-neutral-600 my-2" />

        {docStatusBanner && (
          <div className="my-2 py-1 px-2 border-y-2 border-neutral-900 text-center font-bold uppercase tracking-[0.12em] text-[10px]">
            {docStatusBanner}
          </div>
        )}

        {/* Receipt Information */}
        <div className="space-y-0.5 text-[10.5px]">
          {f.receiptNumber && (
            <div className="flex justify-between gap-2">
              <span className="text-neutral-600">{isPrelim ? 'BILL #' : 'RECEIPT #'}</span>
              <span className="font-semibold">{receipt.receiptNumber}</span>
            </div>
          )}
          {f.dateTime && (
            <div className="flex justify-between gap-2">
              <span className="text-neutral-600">DATE</span>
              <span className="text-right">{dateStr}</span>
            </div>
          )}
          {f.tableNumber && receipt.tableNumber && (
            <div className="flex justify-between gap-2">
              <span className="text-neutral-600">TABLE</span>
              <span className="font-semibold">{receipt.tableNumber}</span>
            </div>
          )}
          {f.partySize && receipt.orderType === 'dine-in' && (
            <div className="flex justify-between gap-2">
              <span className="text-neutral-600">GUESTS</span>
              <span>{receipt.partySize}</span>
            </div>
          )}
          {f.customerName && receipt.customerName && (
            <div className="flex justify-between gap-2">
              <span className="text-neutral-600">GUEST</span>
              <span className="text-right truncate max-w-[60%]">{receipt.customerName}</span>
            </div>
          )}
          {f.waiterName && (
            <div className="flex justify-between gap-2">
              <span className="text-neutral-600">WAITER</span>
              <span>{receipt.waiterName}</span>
            </div>
          )}
          {f.cashierName && (
            <div className="flex justify-between gap-2">
              <span className="text-neutral-600">CASHIER</span>
              <span>{receipt.cashierName}</span>
            </div>
          )}
        </div>

        <div className="border-t border-dotted border-neutral-600 my-2.5" />

        {/* Order Details */}
        <div className="flex justify-between text-[10px] font-bold uppercase tracking-wider text-neutral-700 pb-1">
          <span>QTY / ITEM</span>
          <span>TOTAL</span>
        </div>
        <div className="border-t border-dotted border-neutral-500 mb-2" />

        <div className="space-y-1.5">
          {receipt.items.map((it) => (
            <div key={it.id} className="space-y-0.5">
              <div className="flex justify-between gap-2 items-start">
                <span className="min-w-0 break-words">
                  <strong className="mr-1">{it.qty}x</strong>
                  {it.name}
                  {it.variantName ? ` (${it.variantName})` : ''}
                </span>
                <span className="shrink-0 font-medium">{money(it.unitPrice * it.qty)}</span>
              </div>
              {f.unitPrice && it.qty > 1 && (
                <div className="text-[9.5px] text-neutral-600 pl-4">
                  @ {money(it.unitPrice)} each
                </div>
              )}
              {it.modifiers.length > 0 && (
                <div className="text-[9.5px] text-neutral-600 pl-4">+ {it.modifiers.join(', ')}</div>
              )}
            </div>
          ))}
        </div>

        <div className="border-t border-dotted border-neutral-600 my-2.5" />

        {/* Payment Summary */}
        <div className="space-y-0.5">
          {f.subtotal && (
            <div className="flex justify-between">
              <span>SUBTOTAL</span>
              <span>{money(receipt.subtotal)}</span>
            </div>
          )}
          {f.tax && receipt.tax > 0 && (
            <div className="flex justify-between">
              <span>TAX ({receipt.taxRate}%)</span>
              <span>{money(receipt.tax)}</span>
            </div>
          )}
          {f.discount && receipt.discount > 0 && (
            <div className="flex justify-between">
              <span>DISCOUNT</span>
              <span>-{money(receipt.discount)}</span>
            </div>
          )}
          {f.serviceFee && receipt.serviceFee > 0 && (
            <div className="flex justify-between">
              <span>SERVICE CHARGE</span>
              <span>{money(receipt.serviceFee)}</span>
            </div>
          )}
          {f.deliveryFee && receipt.deliveryFee > 0 && (
            <div className="flex justify-between">
              <span>DELIVERY FEE</span>
              <span>{money(receipt.deliveryFee)}</span>
            </div>
          )}
          {f.tip && receipt.tip > 0 && (
            <div className="flex justify-between">
              <span>TIP</span>
              <span>{money(receipt.tip)}</span>
            </div>
          )}
          <div className="border-t border-dotted border-neutral-700 my-1.5" />
          <div className={`flex justify-between font-bold ${is58 ? 'text-xs' : 'text-sm'}`}>
            <span>{isPrelim ? 'EST. GRAND TOTAL' : 'TOTAL'}</span>
            <span>{money(receipt.total)}</span>
          </div>
          {f.dualCurrency && (
            <div className="flex justify-between text-[10px] text-neutral-600">
              <span>SLSH EQUIV.</span>
              <span>{slsh(receipt.total)}</span>
            </div>
          )}
          {f.paidBalance && (
            <>
              <div className="flex justify-between pt-1">
                <span>AMOUNT PAID</span>
                <span>{money(receipt.paidAmount)}</span>
              </div>
              <div className="flex justify-between font-bold">
                <span>BALANCE DUE</span>
                <span>{money(receipt.balanceDue)}</span>
              </div>
            </>
          )}
          {receipt.paymentMethod && (
            <div className="flex justify-between text-[10px] text-neutral-600 pt-0.5 uppercase">
              <span>METHOD</span>
              <span>{receipt.paymentMethod}</span>
            </div>
          )}
        </div>

        {/* Optional Customer Signature */}
        {snap.showSignature && f.signature && (
          <div className="pt-7 pb-2 text-center">
            <div className="border-b border-neutral-800 w-3/4 mx-auto mb-1" />
            <div className="text-[9.5px] uppercase tracking-widest text-neutral-600">
              Customer Signature
            </div>
          </div>
        )}

        {isPrelim && (
          <div className="mt-2 text-center text-[9.5px] font-bold uppercase tracking-wider text-neutral-700">
            Not a paid receipt · Please pay at cashier
          </div>
        )}

        {f.footer && snap.footer && (
          <>
            <div className="border-t border-dotted border-neutral-600 my-2.5" />
            <div className="text-center text-[10px] tracking-wide font-semibold text-neutral-800">
              {snap.footer}
            </div>
          </>
        )}
      </div>
    );
  }

  /* =========================================================================
     TEMPLATE 2: OFFICIAL HOTEL / RESTAURANT BILL (Andalus Hotel inspired)
     Clean white paper, elegant serif headings, dotted dividers, invoice table
  ========================================================================= */
  if (tpl === 'hotel') {
    return (
      <div
        className={`${widthCls} mx-auto bg-white text-black border border-neutral-300 shadow-sm ${
          is58 ? 'px-3 py-4 text-[10px]' : 'px-6 py-7 text-[12px]'
        } leading-relaxed`}
        style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
      >
        {/* Header */}
        <div className="text-center space-y-1 pb-3">
          {f.logo && snap.logoDataUrl && (
            <img
              src={snap.logoDataUrl}
              alt={snap.name}
              className={`${is58 ? 'w-11 h-11' : 'w-16 h-16'} object-contain mx-auto mb-1.5`}
            />
          )}
          <div className={`font-bold uppercase tracking-[0.12em] ${is58 ? 'text-sm' : 'text-xl'}`}>
            {snap.name}
          </div>
          {f.address && snap.address && (
            <div className="text-[10.5px] text-neutral-700">{snap.address}</div>
          )}
          {f.phone && snap.phone && (
            <div className="text-[10.5px] text-neutral-700">Phone: {snap.phone}</div>
          )}
          {f.restaurantCode && snap.code && (
            <div className="text-[10px] uppercase tracking-widest text-neutral-600">
              Code: {snap.code}
            </div>
          )}
        </div>

        {/* Large centered title */}
        <div className="my-3 py-1.5 border-y border-neutral-900 text-center">
          <div className={`font-bold tracking-[0.24em] uppercase ${is58 ? 'text-sm' : 'text-lg'}`}>
            {isPrelim ? 'PRELIMINARY BILL' : 'RECEIPT'}
          </div>
          {isUnpaidOrPartial && (
            <div className="text-[9.5px] font-bold uppercase tracking-[0.18em] mt-0.5 text-neutral-800">
              {receipt.status === 'partial' ? 'PAYMENT PENDING · PARTIAL PAID' : 'PAYMENT PENDING · UNPAID'}
            </div>
          )}
        </div>

        {/* Customer & Transaction Information */}
        <div
          className={`grid ${is58 ? 'grid-cols-1' : 'grid-cols-2'} gap-x-4 gap-y-1 text-[10.5px] py-2 font-mono-num`}
        >
          {f.receiptNumber && (
            <div className="flex justify-between gap-2">
              <span className="text-neutral-600">{isPrelim ? 'Bill No:' : 'Receipt No:'}</span>
              <span className="font-semibold">{receipt.receiptNumber}</span>
            </div>
          )}
          {f.transactionId && (
            <div className="flex justify-between gap-2">
              <span className="text-neutral-600">Trans ID:</span>
              <span className="font-semibold">{receipt.transactionId}</span>
            </div>
          )}
          {f.dateTime && (
            <div className="flex justify-between gap-2">
              <span className="text-neutral-600">Date:</span>
              <span className="text-right">{dateStr}</span>
            </div>
          )}
          {f.orderType && (
            <div className="flex justify-between gap-2">
              <span className="text-neutral-600">Order Type:</span>
              <span className="uppercase font-semibold">{receipt.orderType}</span>
            </div>
          )}
          {f.customerName && (
            <div className="flex justify-between gap-2">
              <span className="text-neutral-600">Customer:</span>
              <span className="text-right truncate">{receipt.customerName}</span>
            </div>
          )}
          {f.customerPhone && receipt.customerPhone && (
            <div className="flex justify-between gap-2">
              <span className="text-neutral-600">Phone:</span>
              <span>{receipt.customerPhone}</span>
            </div>
          )}
          {f.tableNumber && receipt.tableNumber && (
            <div className="flex justify-between gap-2">
              <span className="text-neutral-600">Table:</span>
              <span className="font-semibold">{receipt.tableNumber}</span>
            </div>
          )}
          {f.partySize && receipt.orderType === 'dine-in' && (
            <div className="flex justify-between gap-2">
              <span className="text-neutral-600">Party Size:</span>
              <span>{receipt.partySize}</span>
            </div>
          )}
          {f.waiterName && (
            <div className="flex justify-between gap-2">
              <span className="text-neutral-600">Waiter:</span>
              <span>{receipt.waiterName}</span>
            </div>
          )}
          {f.cashierName && (
            <div className="flex justify-between gap-2">
              <span className="text-neutral-600">Cashier:</span>
              <span>{receipt.cashierName}</span>
            </div>
          )}
        </div>

        <div className="border-t border-dotted border-neutral-700 my-2" />

        {/* Itemized Bill Table */}
        <div className="flex justify-between font-bold uppercase tracking-wider text-[10.5px] py-1 border-b border-dotted border-neutral-700">
          <span>DESCRIPTION</span>
          <span>AMOUNT</span>
        </div>

        <div className="divide-y divide-dotted divide-neutral-300 my-1 font-mono-num text-[11px]">
          {receipt.items.map((it) => (
            <div key={it.id} className="py-1.5 flex justify-between gap-2 items-start">
              <div className="min-w-0">
                <div className="font-medium break-words">
                  {it.qty} × {it.name}
                  {it.variantName ? ` (${it.variantName})` : ''}
                </div>
                {f.unitPrice && (
                  <div className="text-[9.5px] text-neutral-600">
                    Unit: {money(it.unitPrice)}
                    {it.modifiers.length > 0 ? ` · ${it.modifiers.join(', ')}` : ''}
                  </div>
                )}
              </div>
              <span className="shrink-0 font-semibold">{money(it.unitPrice * it.qty)}</span>
            </div>
          ))}
        </div>

        <div className="border-t border-dotted border-neutral-700 my-2" />

        {/* Financial Summary */}
        <div className="space-y-1 font-mono-num text-[11px]">
          {f.foodDrinksBreakdown && (
            <div className="flex justify-between">
              <span>Food &amp; Drinks</span>
              <span>{money(receipt.foodDrinksTotal)}</span>
            </div>
          )}
          {f.extraOrdersBreakdown && receipt.extraOrdersTotal > 0 && (
            <div className="flex justify-between">
              <span>Additional Orders</span>
              <span>{money(receipt.extraOrdersTotal)}</span>
            </div>
          )}
          {f.subtotal && (
            <div className="flex justify-between font-semibold pt-0.5">
              <span>Subtotal</span>
              <span>{money(receipt.subtotal)}</span>
            </div>
          )}
          {f.serviceFee && receipt.serviceFee > 0 && (
            <div className="flex justify-between">
              <span>Service Fee</span>
              <span>{money(receipt.serviceFee)}</span>
            </div>
          )}
          {f.tax && receipt.tax > 0 && (
            <div className="flex justify-between">
              <span>Tax ({receipt.taxRate}%)</span>
              <span>{money(receipt.tax)}</span>
            </div>
          )}
          {f.discount && receipt.discount > 0 && (
            <div className="flex justify-between">
              <span>Discount</span>
              <span>-{money(receipt.discount)}</span>
            </div>
          )}
          {f.deliveryFee && receipt.deliveryFee > 0 && (
            <div className="flex justify-between">
              <span>Delivery Fee</span>
              <span>{money(receipt.deliveryFee)}</span>
            </div>
          )}
          {f.tip && receipt.tip > 0 && (
            <div className="flex justify-between">
              <span>Tip</span>
              <span>{money(receipt.tip)}</span>
            </div>
          )}

          <div className="border-t border-neutral-900 my-1.5" />
          <div className={`flex justify-between font-bold ${is58 ? 'text-xs' : 'text-sm'}`}>
            <span>{isPrelim ? 'EST. GRAND TOTAL' : 'TOTAL'}</span>
            <span>{money(receipt.total)}</span>
          </div>
          {f.dualCurrency && (
            <div className="flex justify-between text-[10px] text-neutral-600">
              <span>Equivalent (SLSH)</span>
              <span>{slsh(receipt.total)}</span>
            </div>
          )}
          {f.paidBalance && (
            <>
              <div className="flex justify-between pt-1">
                <span>PAID</span>
                <span>{money(receipt.paidAmount)}</span>
              </div>
              <div className="flex justify-between font-bold">
                <span>REMAINING BALANCE</span>
                <span>{money(receipt.balanceDue)}</span>
              </div>
            </>
          )}
        </div>

        {/* Signature */}
        {snap.showSignature && f.signature && (
          <div className="pt-8 pb-2 flex justify-between gap-6 text-[9.5px] uppercase tracking-wider text-neutral-600">
            <div className="flex-1 text-center">
              <div className="border-b border-neutral-800 mb-1" />
              <span>Customer Signature</span>
            </div>
            <div className="flex-1 text-center">
              <div className="border-b border-neutral-800 mb-1" />
              <span>Authorized Cashier</span>
            </div>
          </div>
        )}

        <div className="border-t border-dotted border-neutral-700 my-3" />

        {/* Footer */}
        <div className="text-center space-y-1">
          {isPrelim && (
            <div className="text-[9.5px] font-bold uppercase tracking-[0.14em] text-neutral-800">
              Preliminary bill — Payment pending / unpaid
            </div>
          )}
          {f.footer && (
            <div className="font-bold uppercase tracking-[0.12em] text-[10.5px]">
              {snap.footer || 'THANK YOU FOR CHOOSING HAMDAAN RESTAURANT'}
            </div>
          )}
          {f.phone && snap.phone && (
            <div className="text-[9.5px] text-neutral-600">
              {snap.name} · {snap.phone}
            </div>
          )}
        </div>
      </div>
    );
  }

  /* =========================================================================
     TEMPLATE 3: MODERN PROFESSIONAL POS THERMAL RECEIPT (B&W + QR Code)
  ========================================================================= */
  return (
    <div
      className={`${widthCls} mx-auto bg-white text-black border border-neutral-300 shadow-sm ${
        is58 ? 'px-3 py-4 text-[10px]' : 'px-5 py-5 text-[11px]'
      } leading-snug`}
    >
      {/* Header */}
      <div className="text-center space-y-0.5 pb-2.5">
        {f.logo && snap.logoDataUrl && (
          <img
            src={snap.logoDataUrl}
            alt={snap.name}
            className={`${is58 ? 'w-10 h-10' : 'w-12 h-12'} object-contain mx-auto mb-1 grayscale contrast-150`}
          />
        )}
        <div className={`font-extrabold uppercase tracking-wider ${is58 ? 'text-sm' : 'text-base'}`}>
          {snap.name}
        </div>
        {f.address && snap.address && (
          <div className="text-[9.5px] text-neutral-700">{snap.address}</div>
        )}
        {f.phone && snap.phone && (
          <div className="text-[9.5px] text-neutral-700">{snap.phone}</div>
        )}
      </div>

      {/* Prominent Order Mode Strip */}
      {f.orderType && (
        <div className="border-y-2 border-black py-1 text-center font-bold uppercase tracking-[0.2em] text-[11px] mb-2">
          <div>
            {receipt.orderType.toUpperCase()}
            {f.tableNumber && receipt.tableNumber ? ` · ${receipt.tableNumber}` : ''}
          </div>
          {docStatusBanner && (
            <div className="text-[9.5px] tracking-[0.15em] font-extrabold mt-0.5">
              {docStatusBanner}
            </div>
          )}
        </div>
      )}

      {/* Transaction Info */}
      <div className="space-y-0.5 font-mono-num text-[10px] pb-2">
        {f.receiptNumber && (
          <div className="flex justify-between gap-2">
            <span className="text-neutral-600">{isPrelim ? 'Bill #:' : 'Receipt:'}</span>
            <span className="font-bold">{receipt.receiptNumber}</span>
          </div>
        )}
        {f.transactionId && (
          <div className="flex justify-between gap-2">
            <span className="text-neutral-600">Txn ID:</span>
            <span>{receipt.transactionId}</span>
          </div>
        )}
        {f.dateTime && (
          <div className="flex justify-between gap-2">
            <span className="text-neutral-600">Date:</span>
            <span>{dateStr}</span>
          </div>
        )}
        {(f.waiterName || f.cashierName) && (
          <div className="flex justify-between gap-2">
            <span className="text-neutral-600">Server / Cashier:</span>
            <span className="text-right">
              {f.waiterName ? receipt.waiterName : ''}
              {f.waiterName && f.cashierName ? ' / ' : ''}
              {f.cashierName ? receipt.cashierName : ''}
            </span>
          </div>
        )}
        {f.customerName && receipt.customerName && (
          <div className="flex justify-between gap-2">
            <span className="text-neutral-600">Customer:</span>
            <span className="truncate max-w-[60%]">{receipt.customerName}</span>
          </div>
        )}
      </div>

      <div className="border-t border-dotted border-black my-1.5" />

      {/* Items */}
      <div className="grid grid-cols-12 text-[9.5px] font-bold uppercase pb-1">
        <span className="col-span-2">QTY</span>
        <span className="col-span-5">ITEM</span>
        <span className="col-span-2 text-right">PRICE</span>
        <span className="col-span-3 text-right">TOTAL</span>
      </div>
      <div className="border-t border-dotted border-black mb-1.5" />

      <div className="space-y-1 font-mono-num text-[10px]">
        {receipt.items.map((it) => (
          <div key={it.id} className="grid grid-cols-12 gap-1 items-start">
            <span className="col-span-2 font-bold">{it.qty}</span>
            <span className="col-span-5 break-words leading-tight">
              {it.name}
              {it.variantName ? ` (${it.variantName})` : ''}
            </span>
            <span className="col-span-2 text-right text-neutral-700">
              {it.unitPrice.toFixed(2)}
            </span>
            <span className="col-span-3 text-right font-semibold">
              {(it.unitPrice * it.qty).toFixed(2)}
            </span>
          </div>
        ))}
      </div>

      <div className="border-t border-dotted border-black my-2" />

      {/* Payment Breakdown */}
      <div className="space-y-0.5 font-mono-num text-[10.5px]">
        {f.subtotal && (
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span>{money(receipt.subtotal)}</span>
          </div>
        )}
        {f.discount && receipt.discount > 0 && (
          <div className="flex justify-between">
            <span>Discount</span>
            <span>-{money(receipt.discount)}</span>
          </div>
        )}
        {f.tax && receipt.tax > 0 && (
          <div className="flex justify-between">
            <span>Tax ({receipt.taxRate}%)</span>
            <span>{money(receipt.tax)}</span>
          </div>
        )}
        {f.deliveryFee && receipt.deliveryFee > 0 && (
          <div className="flex justify-between">
            <span>Delivery Fee</span>
            <span>{money(receipt.deliveryFee)}</span>
          </div>
        )}
        {f.serviceFee && receipt.serviceFee > 0 && (
          <div className="flex justify-between">
            <span>Service Fee</span>
            <span>{money(receipt.serviceFee)}</span>
          </div>
        )}
        {f.tip && receipt.tip > 0 && (
          <div className="flex justify-between">
            <span>Tip</span>
            <span>{money(receipt.tip)}</span>
          </div>
        )}
        <div className="border-t border-black my-1" />
        <div className={`flex justify-between font-extrabold ${is58 ? 'text-xs' : 'text-sm'}`}>
          <span>{isPrelim ? 'EST. GRAND TOTAL' : 'NET TOTAL'}</span>
          <span>{money(receipt.total)}</span>
        </div>
        {f.dualCurrency && (
          <div className="flex justify-between text-[9.5px] text-neutral-700">
            <span>SLSH</span>
            <span>{slsh(receipt.total)}</span>
          </div>
        )}
        {f.paidBalance && (
          <>
            <div className="flex justify-between pt-0.5">
              <span>Amount Paid</span>
              <span>{money(receipt.paidAmount)}</span>
            </div>
            <div className="flex justify-between font-bold">
              <span>Balance</span>
              <span>{money(receipt.balanceDue)}</span>
            </div>
          </>
        )}
        {receipt.paymentMethod && (
          <div className="flex justify-between text-[9.5px] uppercase text-neutral-700">
            <span>Method</span>
            <span>{receipt.paymentMethod}</span>
          </div>
        )}
      </div>

      {/* Unique Safe Verification QR Code */}
      {snap.showQrCode && f.qrCode && (
        <div className="mt-3 pt-2.5 border-t border-dotted border-black text-center space-y-1">
          <ReceiptQrImage receipt={receipt} size={is58 ? 84 : 104} />
          <div className="font-mono-num text-[9px] text-neutral-700">
            {receipt.qrVerifyCode} · {receipt.receiptNumber}
          </div>
          <div className="text-[8.5px] text-neutral-500">
            Scan for authorized receipt verification
          </div>
        </div>
      )}

      {/* Footer */}
      {f.footer && (
        <div className="mt-2.5 pt-2 border-t border-dotted border-black text-center space-y-0.5">
          {isPrelim && (
            <div className="text-[9px] font-bold uppercase tracking-wider text-neutral-800">
              Preliminary bill · Not a payment receipt
            </div>
          )}
          <div className="font-bold uppercase tracking-widest text-[11px]">
            {snap.footer || 'THANK YOU'}
          </div>
          <div className="text-[9.5px] font-semibold uppercase tracking-wider text-neutral-700">
            {snap.name}
          </div>
          {snap.header && <div className="text-[9px] text-neutral-500">{snap.header}</div>}
        </div>
      )}
    </div>
  );
};
