import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Download,
  Lock,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import {
  CurrencyCode,
  formatMoney,
  ReceiptFieldVisibility,
  ReceiptPaperSize,
  ReceiptTemplateId,
} from '../../types/pos';
import {
  buildPreviewReceipt,
  getEffectiveReceiptConfig,
  PreviewScenario,
} from '../../lib/receiptBuilder';
import {
  downloadReceiptPdf,
  getPaperDimensionsMm,
} from '../../lib/receiptExport';
import {
  detectPrinterAvailability,
  executeReceiptPrint,
  getPrintBridgeUrl,
  isPrinterSimulatedDisconnected,
  setPrintBridgeUrl,
  setPrinterSimulatedDisconnected,
} from '../../lib/printEngine';
import { ReceiptRenderer } from '../receipts/ReceiptTemplates';

const TEMPLATE_META: {
  id: ReceiptTemplateId;
  title: string;
  subtitle: string;
  styleTag: string;
}[] = [
  {
    id: 'steakhouse',
    title: 'Classic Premium Steakhouse',
    subtitle: 'Narrow thermal receipt · warm ivory or white paper · monospaced typography · dotted dividers · optional signature',
    styleTag: 'Monospace Thermal',
  },
  {
    id: 'hotel',
    title: 'Official Hotel Bill',
    subtitle: 'Clean white invoice · elegant serif headings · DESCRIPTION | AMOUNT table · Food & Drinks / Extra Orders summary',
    styleTag: 'Serif Invoice',
  },
  {
    id: 'modern_thermal',
    title: 'Modern POS Thermal Receipt',
    subtitle: 'Crisp B&W thermal · bold order mode banner · itemized Qty/Price/Total · unique verification QR code',
    styleTag: 'B&W POS + QR',
  },
];

const SCENARIOS: { id: PreviewScenario; label: string }[] = [
  { id: 'paid', label: 'Fully Paid' },
  { id: 'partial', label: 'Partial Pay' },
  { id: 'unpaid', label: 'Unpaid Bill' },
  { id: 'extra', label: 'Extra Order' },
  { id: 'takeaway', label: 'Takeaway' },
  { id: 'delivery', label: 'Delivery' },
  { id: 'slsh', label: 'SLSH View' },
];

const FIELD_TOGGLES: { key: keyof ReceiptFieldVisibility; label: string }[] = [
  { key: 'logo', label: 'Logo' },
  { key: 'address', label: 'Address' },
  { key: 'phone', label: 'Phone' },
  { key: 'restaurantCode', label: 'Restaurant Code' },
  { key: 'receiptNumber', label: 'Receipt #' },
  { key: 'transactionId', label: 'Transaction ID' },
  { key: 'dateTime', label: 'Date & Time' },
  { key: 'orderType', label: 'Order Mode' },
  { key: 'tableNumber', label: 'Table Number' },
  { key: 'partySize', label: 'Party Size' },
  { key: 'customerName', label: 'Customer Name' },
  { key: 'customerPhone', label: 'Customer Phone' },
  { key: 'waiterName', label: 'Waiter Name' },
  { key: 'cashierName', label: 'Cashier Name' },
  { key: 'unitPrice', label: 'Unit Price' },
  { key: 'foodDrinksBreakdown', label: 'Food & Drinks' },
  { key: 'extraOrdersBreakdown', label: 'Extra Orders Line' },
  { key: 'subtotal', label: 'Subtotal' },
  { key: 'serviceFee', label: 'Service Fee' },
  { key: 'tax', label: 'Tax' },
  { key: 'discount', label: 'Discount' },
  { key: 'deliveryFee', label: 'Delivery Fee' },
  { key: 'tip', label: 'Tip' },
  { key: 'paidBalance', label: 'Paid & Balance' },
  { key: 'dualCurrency', label: 'USD / SLSH' },
  { key: 'signature', label: 'Signature Line' },
  { key: 'qrCode', label: 'QR Code' },
  { key: 'footer', label: 'Footer Message' },
];

export const ReceiptDesignModule: React.FC = () => {
  const {
    state,
    currentStaff,
    updateSettings,
    updateReceiptConfig,
    restoreDefaultReceiptConfig,
    setActiveIssuedReceipt,
    uploadPermanentLogo,
    removePermanentLogo,
    showToast,
  } = usePOS();
  const { settings, issuedReceipts, printHistory } = state;
  const config = getEffectiveReceiptConfig(settings);
  const isAdmin = currentStaff?.role === 'admin';

  const [previewTemplate, setPreviewTemplate] = useState<ReceiptTemplateId>(config.defaultTemplate);
  const [scenario, setScenario] = useState<PreviewScenario>('paid');
  const [verifyQuery, setVerifyQuery] = useState('');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'final' | 'preliminary'>('all');
  const [busyPdf, setBusyPdf] = useState(false);
  const [bridgeInput, setBridgeInput] = useState(() => getPrintBridgeUrl());
  const [simDisconnected, setSimDisconnected] = useState(() => isPrinterSimulatedDisconnected());
  const [printerCheckMsg, setPrinterCheckMsg] = useState('');
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoProgress, setLogoProgress] = useState(0);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [failedLogoFile, setFailedLogoFile] = useState<File | null>(null);
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);
  const [removingLogo, setRemovingLogo] = useState(false);

  const previewReceipt = useMemo(
    () => buildPreviewReceipt(settings, previewTemplate, scenario),
    [previewTemplate, scenario, settings]
  );

  const prelimCount = useMemo(
    () => issuedReceipts.filter((r) => Boolean(r.isPreliminary || r.billType === 'preliminary')).length,
    [issuedReceipts]
  );
  const finalCount = issuedReceipts.length - prelimCount;

  const filteredHistory = useMemo(() => {
    const q = verifyQuery.trim().toLowerCase();
    return issuedReceipts.filter((r) => {
      const isPrelim = Boolean(r.isPreliminary || r.billType === 'preliminary');
      if (historyFilter === 'preliminary' && !isPrelim) return false;
      if (historyFilter === 'final' && isPrelim) return false;
      if (!q) return true;
      return (
        r.receiptNumber.toLowerCase().includes(q) ||
        r.transactionId.toLowerCase().includes(q) ||
        r.qrVerifyCode.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q)
      );
    });
  }, [historyFilter, issuedReceipts, verifyQuery]);

  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 p-6 flex items-center gap-3 text-sm text-amber-800 dark:text-amber-200">
        <Lock className="w-5 h-5 shrink-0" />
        <div>
          <div className="font-bold">Admin Permission Required</div>
          <div className="text-xs mt-0.5">
            Only Admin can preview, customize, or change the default receipt and bill design. Cashiers automatically print using the Admin-selected default template.
          </div>
        </div>
      </div>
    );
  }

  const performLogoUpload = async (file: File) => {
    setLogoError(null);
    setFailedLogoFile(null);
    setLogoUploading(true);
    setLogoProgress(5);
    try {
      const res = await uploadPermanentLogo(file, (pct) => setLogoProgress(pct));
      if (!res.ok) {
        setLogoError(res.error || 'Could not upload receipt logo.');
        setFailedLogoFile(file);
      }
    } finally {
      setLogoUploading(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await performLogoUpload(file);
    e.target.value = '';
  };

  const handleConfirmRemoveLogo = async () => {
    setRemovingLogo(true);
    try {
      const res = await removePermanentLogo();
      if (res.ok) setConfirmRemoveOpen(false);
    } finally {
      setRemovingLogo(false);
    }
  };

  const handleSelectDefault = (tpl: ReceiptTemplateId) => {
    const res = updateReceiptConfig({ defaultTemplate: tpl });
    if (res.ok) {
      setPreviewTemplate(tpl);
      showToast(
        `${TEMPLATE_META.find((m) => m.id === tpl)?.title} set as default receipt`,
        'success'
      );
    } else {
      showToast(res.error || 'Could not update default design', 'error');
    }
  };

  const toggleField = (key: keyof ReceiptFieldVisibility) => {
    updateReceiptConfig({
      fields: {
        ...config.fields,
        [key]: !config.fields[key],
      },
    });
  };

  const handleTestPdf = async () => {
    setBusyPdf(true);
    try {
      await downloadReceiptPdf(previewReceipt, previewTemplate, config.paperSize);
      showToast('Sample receipt PDF downloaded', 'success');
    } catch {
      showToast('PDF export failed', 'error');
    } finally {
      setBusyPdf(false);
    }
  };

  const handleTestPrint = async () => {
    const res = await executeReceiptPrint(previewReceipt, previewTemplate, config.paperSize);
    if (res.ok) {
      showToast('Test print sent cleanly', 'success');
    } else {
      showToast(res.error || 'Printer error', 'error');
    }
  };

  const handleSaveBridge = async () => {
    setPrintBridgeUrl(bridgeInput);
    const info = await detectPrinterAvailability();
    setPrinterCheckMsg(`${info.label}: ${info.detail}`);
    showToast(info.label, info.available ? 'success' : 'error');
  };

  const paperDims = getPaperDimensionsMm(
    config.paperSize,
    config.customPaperWidthMm,
    config.customPaperHeightMm
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-violet-500" />
            <h3 className="font-display font-bold text-xl text-slate-900 dark:text-white">
              Receipt &amp; Bill Designs (3-in-1 System)
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Admin-only control. Choose the default template used by Cashiers and syncs across all devices via Firestore. Previously issued receipts always keep their original template.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => restoreDefaultReceiptConfig()}
            className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Restore Defaults
          </button>
          <button
            type="button"
            onClick={() => {
              updateReceiptConfig({ ...config });
              showToast('Receipt settings saved & synced to cloud', 'success');
            }}
            className="btn-pos-gradient px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" /> Save &amp; Sync Settings
          </button>
        </div>
      </div>

      {/* 3 Selectable Template Preview Cards */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {TEMPLATE_META.map((meta) => {
          const isDefault = config.defaultTemplate === meta.id;
          const isSelected = previewTemplate === meta.id;
          const cardReceipt = buildPreviewReceipt(settings, meta.id, scenario);
          return (
            <div
              key={meta.id}
              className={`rounded-2xl border overflow-hidden flex flex-col transition-all ${
                isDefault
                  ? 'border-emerald-500 ring-2 ring-emerald-500/20 bg-white dark:bg-[#111C35]'
                  : isSelected
                  ? 'border-blue-500 ring-2 ring-blue-500/20 bg-white dark:bg-[#111C35]'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35]'
              }`}
            >
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                      {meta.styleTag}
                    </div>
                    <h4 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                      {meta.title}
                    </h4>
                  </div>
                  {isDefault && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold uppercase shrink-0">
                      <Check className="w-3 h-3" /> Default
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  {meta.subtitle}
                </p>
              </div>

              <div
                onClick={() => setPreviewTemplate(meta.id)}
                className="p-3 bg-slate-200/70 dark:bg-slate-950/70 max-h-[340px] overflow-y-auto cursor-pointer flex-1"
              >
                <ReceiptRenderer
                  receipt={cardReceipt}
                  overrideTemplate={meta.id}
                  compact
                />
              </div>

              <div className="p-3 border-t border-slate-200 dark:border-slate-800 flex gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewTemplate(meta.id)}
                  className="flex-1 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Inspect
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectDefault(meta.id)}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                    isDefault
                      ? 'bg-emerald-600 text-white'
                      : 'btn-pos-gradient'
                  }`}
                >
                  {isDefault ? 'Active Default' : 'Set as Default'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Live Scenario Tester + Full-Size Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Controls Column */}
        <div className="lg:col-span-6 space-y-5">
          {/* Branding & Footers */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-4 text-xs">
            <h4 className="font-display font-bold text-sm">Branding, Contact &amp; Footers</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-slate-500 font-medium">Restaurant Name</span>
                <input
                  value={settings.restaurantName}
                  onChange={(e) => updateSettings({ restaurantName: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-500 font-medium">Restaurant Code (Optional)</span>
                <input
                  value={config.restaurantCode}
                  onChange={(e) => updateReceiptConfig({ restaurantCode: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-500 font-medium">Address</span>
                <input
                  value={settings.location}
                  onChange={(e) => updateSettings({ location: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-500 font-medium">Phone Number</span>
                <input
                  value={settings.phone}
                  onChange={(e) => updateSettings({ phone: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
                />
              </label>
            </div>
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-3">
                {settings.logoDataUrl && (
                  <img
                    src={settings.logoDataUrl}
                    alt="Logo"
                    className="w-12 h-12 rounded-xl object-contain bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-1"
                  />
                )}
                <label
                  className={`btn-pos-gradient px-3.5 py-2 rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                    logoUploading ? 'opacity-60 pointer-events-none' : ''
                  }`}
                >
                  {logoUploading ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>{settings.logoDataUrl ? 'Replace Logo' : 'Upload Logo'}</span>
                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,.svg,image/jpeg,image/png,image/webp,image/svg+xml"
                    onChange={handleLogoUpload}
                    disabled={logoUploading}
                    className="hidden"
                  />
                </label>
                {settings.logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setConfirmRemoveOpen(true)}
                    className="px-2.5 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-500 font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Remove Logo</span>
                  </button>
                )}
              </div>
              {logoUploading && (
                <div className="space-y-1 max-w-xs">
                  <div className="flex justify-between text-[10px] font-semibold text-blue-600 dark:text-blue-400">
                    <span>Saving permanently...</span>
                    <span className="font-mono-num">{logoProgress}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div className="h-full bg-blue-600 transition-all" style={{ width: `${logoProgress}%` }} />
                  </div>
                </div>
              )}
              {logoError && (
                <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] text-rose-700 dark:text-rose-300">
                  <span>{logoError}</span>
                  {failedLogoFile && (
                    <button
                      type="button"
                      onClick={() => void performLogoUpload(failedLogoFile)}
                      className="px-2 py-0.5 rounded bg-rose-600 text-white font-bold cursor-pointer shrink-0"
                    >
                      Retry
                    </button>
                  )}
                </div>
              )}
              {confirmRemoveOpen && (
                <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
                  <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] p-6 space-y-4 shadow-2xl">
                    <h4 className="font-display font-bold text-base">Remove Restaurant Logo?</h4>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      This will permanently remove the saved logo from the server, receipts, and all connected devices.
                    </p>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveOpen(false)}
                        disabled={removingLogo}
                        className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleConfirmRemoveLogo()}
                        disabled={removingLogo}
                        className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                      >
                        {removingLogo ? 'Removing...' : 'Yes, Remove'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
            <div className="space-y-2.5 pt-1">
              <label className="block space-y-1">
                <span className="text-slate-500 font-medium">Steakhouse Template Footer</span>
                <input
                  value={config.steakhouseFooter}
                  onChange={(e) => updateReceiptConfig({ steakhouseFooter: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-slate-500 font-medium">Official Hotel Bill Footer</span>
                <input
                  value={config.hotelFooter}
                  onChange={(e) => updateReceiptConfig({ hotelFooter: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-slate-500 font-medium">Modern POS Thermal Footer</span>
                <input
                  value={config.modernFooter}
                  onChange={(e) => updateReceiptConfig({ modernFooter: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </label>
            </div>
          </div>

          {/* Paper Size, Fees, Currency & Options */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-4 text-xs">
            <h4 className="font-display font-bold text-sm">Paper Size, Fees &amp; Currency</h4>
            <div className="flex flex-wrap gap-1.5">
              {(['58mm', '80mm', 'a5', 'a4', 'custom'] as ReceiptPaperSize[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => updateReceiptConfig({ paperSize: p })}
                  className={`px-3 py-2 rounded-xl font-bold border uppercase cursor-pointer ${
                    config.paperSize === p
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900'
                  }`}
                >
                  {p === '58mm' || p === '80mm' ? `${p} Thermal` : p}
                </button>
              ))}
            </div>
            {config.paperSize === 'custom' && (
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-500">Custom Width (mm)</span>
                  <input
                    type="number"
                    min={48}
                    max={300}
                    value={config.customPaperWidthMm}
                    onChange={(e) =>
                      updateReceiptConfig({ customPaperWidthMm: Math.max(48, Number(e.target.value) || 80) })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500">Custom Height (mm)</span>
                  <input
                    type="number"
                    min={100}
                    max={500}
                    value={config.customPaperHeightMm}
                    onChange={(e) =>
                      updateReceiptConfig({ customPaperHeightMm: Math.max(100, Number(e.target.value) || 240) })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
                  />
                </label>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="space-y-1">
                <span className="text-slate-500">Tax (%)</span>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  value={settings.taxRate}
                  onChange={(e) => updateSettings({ taxRate: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-500">Service (%)</span>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  value={config.serviceChargeRate}
                  onChange={(e) =>
                    updateReceiptConfig({ serviceChargeRate: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-500">Delivery ($)</span>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  value={config.deliveryFee}
                  onChange={(e) =>
                    updateReceiptConfig({ deliveryFee: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-500">Currency</span>
                <select
                  value={settings.currency}
                  onChange={(e) => updateSettings({ currency: e.target.value as CurrencyCode })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                >
                  <option value="USD">USD</option>
                  <option value="SLSH">SLSH</option>
                  <option value="SOS">SOS</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-slate-500">Exchange Rate (1 USD = ? SLSH)</span>
              <input
                type="number"
                min={1}
                value={settings.exchangeRate}
                onChange={(e) => updateSettings({ exchangeRate: Math.max(1, Number(e.target.value) || 1) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
              />
            </label>

            <div className="flex flex-wrap gap-3 pt-1">
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={config.showSignature}
                  onChange={() => updateReceiptConfig({ showSignature: !config.showSignature })}
                />
                <span>Show Customer Signature</span>
              </label>
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={config.showQrCode}
                  onChange={() => updateReceiptConfig({ showQrCode: !config.showQrCode })}
                />
                <span>Enable Verification QR Code</span>
              </label>
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={config.warmIvoryPaper}
                  onChange={() => updateReceiptConfig({ warmIvoryPaper: !config.warmIvoryPaper })}
                />
                <span>Warm Ivory Paper (Steakhouse)</span>
              </label>
            </div>
          </div>

          {/* Individual Field Visibility */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-3 text-xs">
            <h4 className="font-display font-bold text-sm">Enable / Disable Receipt Fields</h4>
            <div className="flex flex-wrap gap-2">
              {FIELD_TOGGLES.map((ft) => (
                <label
                  key={ft.key}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border cursor-pointer font-medium transition-colors ${
                    config.fields[ft.key]
                      ? 'border-blue-500/40 bg-blue-50/70 dark:bg-blue-950/30 text-blue-800 dark:text-blue-200'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-500'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={config.fields[ft.key]}
                    onChange={() => toggleField(ft.key)}
                  />
                  <span>{ft.label}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Full Live Preview & Export Tester */}
        <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-hidden flex flex-col">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h4 className="font-display font-bold text-sm">
                  Live Preview · {TEMPLATE_META.find((m) => m.id === previewTemplate)?.title}
                </h4>
                <p className="text-[11px] text-slate-500 font-mono-num">
                  Adapted for {paperDims.label} (preview uses sample amounts)
                </p>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={busyPdf}
                  onClick={handleTestPdf}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" /> PDF
                </button>
                <button
                  type="button"
                  onClick={handleTestPrint}
                  className="btn-pos-gradient px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Print Test
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SCENARIOS.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => setScenario(sc.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                    scenario === sc.id
                      ? 'bg-violet-600 border-violet-600 text-white'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {sc.label}
                </button>
              ))}
            </div>
          </div>

          <div className="print-area flex-1 bg-slate-200/80 dark:bg-slate-950 p-5 overflow-y-auto max-h-[680px]">
            <ReceiptRenderer
              receipt={previewReceipt}
              overrideTemplate={previewTemplate}
              overridePaperSize={config.paperSize}
            />
          </div>
        </div>
      </div>

      {/* Issued Receipt History & QR Verification */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="font-display font-bold text-base flex items-center gap-2">
              <QrCode className="w-4 h-4 text-emerald-500" />
              Issued Receipt History &amp; Verification
            </h4>
            <p className="text-xs text-slate-500">
              Every issued receipt retains its original template and transaction snapshot even if you switch the default design.
            </p>
          </div>
          <input
            type="text"
            value={verifyQuery}
            onChange={(e) => setVerifyQuery(e.target.value)}
            placeholder="Verify REC-#, TXN ID, or VRF code..."
            className="sm:w-72 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono-num"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {([
            { id: 'all', label: `All (${issuedReceipts.length})` },
            { id: 'final', label: `Final Receipts (${finalCount})` },
            { id: 'preliminary', label: `Preliminary Bills (${prelimCount})` },
          ] as const).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setHistoryFilter(item.id)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                historyFilter === item.id
                  ? item.id === 'preliminary'
                    ? 'bg-amber-600 border-amber-600 text-white'
                    : 'bg-blue-600 border-blue-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {filteredHistory.length === 0 ? (
          <div className="text-center py-8 text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
            No matching bills or receipts yet. Use PRINT BILL before payment or process a payment to create records.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                  <th className="p-2.5">Bill / Receipt #</th>
                  <th className="p-2.5">Type</th>
                  <th className="p-2.5">Template</th>
                  <th className="p-2.5">Mode</th>
                  <th className="p-2.5">Customer</th>
                  <th className="p-2.5 text-right">Total</th>
                  <th className="p-2.5 text-center">Status</th>
                  <th className="p-2.5">QR Code</th>
                  <th className="p-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredHistory.slice(0, 60).map((rcp) => {
                  const isPrelim = Boolean(rcp.isPreliminary || rcp.billType === 'preliminary');
                  return (
                    <tr key={rcp.id}>
                      <td className="p-2.5 font-mono-num font-bold">{rcp.receiptNumber}</td>
                      <td className="p-2.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase whitespace-nowrap ${
                            isPrelim
                              ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                              : 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                          }`}
                        >
                          {isPrelim ? 'Preliminary' : 'Final Receipt'}
                        </span>
                      </td>
                      <td className="p-2.5 capitalize">{rcp.templateId.replace('_', ' ')}</td>
                      <td className="p-2.5 uppercase">{rcp.orderType}</td>
                      <td className="p-2.5 truncate max-w-[140px]">{rcp.customerName}</td>
                      <td className="p-2.5 text-right font-mono-num font-bold">
                        {formatMoney(rcp.total, 'USD', rcp.exchangeRate)}
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase whitespace-nowrap ${
                            rcp.status === 'paid' && !isPrelim
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              : rcp.status === 'partial'
                              ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                              : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {isPrelim ? 'Pending' : rcp.status}
                        </span>
                      </td>
                      <td className="p-2.5 font-mono-num text-[11px] text-emerald-600 dark:text-emerald-400">
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> {rcp.qrVerifyCode}
                        </span>
                      </td>
                      <td className="p-2.5 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => setActiveIssuedReceipt(rcp)}
                          className="text-blue-600 dark:text-blue-400 font-bold hover:underline cursor-pointer"
                        >
                          {isPrelim ? 'View / Reprint' : 'Reprint'}
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadReceiptPdf(rcp)}
                          className="text-slate-600 dark:text-slate-300 font-bold hover:underline cursor-pointer"
                        >
                          PDF
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {/* Printer Integration & Diagnostics */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-display font-bold text-sm">Printer Integration &amp; Disconnect Test</h4>
            <p className="text-[11px] text-slate-500">
              Uses isolated iframe printing by default for 58mm/80mm thermal and A5/A4 printers. Optionally connect a local ESC/POS print bridge URL.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={simDisconnected}
              onChange={(e) => {
                const checked = e.target.checked;
                setSimDisconnected(checked);
                setPrinterSimulatedDisconnected(checked);
                setPrinterCheckMsg(
                  checked
                    ? 'Printer Offline Mode active — test Retry & error banner inside ReceiptModal.'
                    : 'Printer connection restored.'
                );
              }}
            />
            <span>Simulate Printer Disconnected</span>
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={bridgeInput}
            onChange={(e) => setBridgeInput(e.target.value)}
            placeholder="Optional print bridge URL (e.g. http://localhost:9100)"
            className="flex-1 min-w-[220px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
          />
          <button
            type="button"
            onClick={() => void handleSaveBridge()}
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer"
          >
            Save &amp; Check Printer
          </button>
        </div>
        {printerCheckMsg && (
          <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
            {printerCheckMsg}
          </div>
        )}
      </div>

      {/* Print Job Audit History */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-3">
        <div>
          <h4 className="font-display font-bold text-base">Print History Log</h4>
          <p className="text-xs text-slate-500">
            Records every bill and receipt print attempt with document number, Cashier name, paper size, status, and timestamp.
          </p>
        </div>
        {printHistory.length === 0 ? (
          <div className="text-center py-6 text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
            No print jobs recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                  <th className="p-2">Receipt / Bill #</th>
                  <th className="p-2">Type</th>
                  <th className="p-2">Cashier</th>
                  <th className="p-2">Paper</th>
                  <th className="p-2">Status</th>
                  <th className="p-2">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {printHistory.slice(0, 40).map((job) => (
                  <tr key={job.id}>
                    <td className="p-2 font-mono-num font-bold">{job.receiptNumber}</td>
                    <td className="p-2 uppercase">{job.billType}</td>
                    <td className="p-2">{job.cashierName}</td>
                    <td className="p-2 font-mono-num">{job.paperSize}</td>
                    <td className="p-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          job.status === 'printed'
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {job.status}
                      </span>
                      {job.errorMessage && (
                        <span className="ml-2 text-[10px] text-rose-500">{job.errorMessage}</span>
                      )}
                    </td>
                    <td className="p-2 font-mono-num text-slate-500">
                      {new Date(job.printedAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
