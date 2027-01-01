import React, { useState } from 'react';
import { LayoutGrid, Palette, Receipt, RefreshCw, Shield, Trash2, Upload } from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { CurrencyCode, TableGridColumns, THEME_PRESETS } from '../../types/pos';
import { ReceiptDesignModule } from './ReceiptDesignModule';
import { formatBytes } from '../../lib/mediaStorage';

export const SettingsModule: React.FC = () => {
  const {
    state,
    currentStaff,
    logoMeta,
    updateSettings,
    updateSpecialPin,
    uploadPermanentLogo,
    removePermanentLogo,
    updateTableLayoutConfig,
    ensureAll99Tables,
    showToast,
  } = usePOS();
  const { settings, tables } = state;
  const activeGridColumns: TableGridColumns = state.tableLayoutConfig?.gridColumns || 6;
  const isAdmin = currentStaff?.role === 'admin';

  const [section, setSection] = useState<'general' | 'receipts'>('general');
  const [centralPin, setCentralPin] = useState('');
  const [viewPrintPin, setViewPrintPin] = useState('');
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoProgress, setLogoProgress] = useState(0);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [failedLogoFile, setFailedLogoFile] = useState<File | null>(null);
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);
  const [removingLogo, setRemovingLogo] = useState(false);

  const performLogoUpload = async (file: File) => {
    setLogoError(null);
    setFailedLogoFile(null);
    setLogoUploading(true);
    setLogoProgress(5);
    try {
      const res = await uploadPermanentLogo(file, (pct) => setLogoProgress(pct));
      if (!res.ok) {
        setLogoError(res.error || 'Could not upload logo. Please retry.');
        setFailedLogoFile(file);
      }
    } finally {
      setLogoUploading(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isAdmin) {
      showToast('Only Admin can upload or replace the restaurant logo.', 'error');
      e.target.value = '';
      return;
    }
    await performLogoUpload(file);
    e.target.value = '';
  };

  const handleConfirmRemoveLogo = async () => {
    setRemovingLogo(true);
    try {
      const res = await removePermanentLogo();
      if (res.ok) {
        setConfirmRemoveOpen(false);
      }
    } finally {
      setRemovingLogo(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Settings Section Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setSection('general')}
          className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors ${
            section === 'general'
              ? 'btn-pos-gradient shadow-sm'
              : 'bg-white dark:bg-[#111C35] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          <Palette className="w-4 h-4" />
          <span>General, Branding &amp; Theme</span>
        </button>
        {isAdmin && (
          <button
            type="button"
            onClick={() => setSection('receipts')}
            className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors ${
              section === 'receipts'
                ? 'btn-pos-gradient shadow-sm'
                : 'bg-white dark:bg-[#111C35] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Receipt className="w-4 h-4" />
            <span>Receipt &amp; Bill Designs</span>
          </button>
        )}
      </div>

      {section === 'receipts' && isAdmin ? (
        <ReceiptDesignModule />
      ) : (
        <>
      {/* Branding & Identity */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-6 space-y-5">
        <h3 className="font-display font-bold text-lg">Branding & Restaurant Profile</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
          <label className="space-y-1">
            <span className="text-xs font-medium text-slate-500">Restaurant Name</span>
            <input
              value={settings.restaurantName}
              onChange={(e) => updateSettings({ restaurantName: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-slate-500">Application Name</span>
            <input
              value={settings.appName}
              onChange={(e) => updateSettings({ appName: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-slate-500">Location / Branch Address</span>
            <input
              value={settings.location}
              onChange={(e) => updateSettings({ location: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-slate-500">Phone Number</span>
            <input
              value={settings.phone}
              onChange={(e) => updateSettings({ phone: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            />
          </label>
        </div>

        <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-4">
            {settings.logoDataUrl ? (
              <img
                src={settings.logoDataUrl}
                alt="Logo"
                className="w-16 h-16 rounded-xl object-contain bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-1"
              />
            ) : (
              <div className="w-16 h-16 rounded-xl bg-slate-100 dark:bg-slate-800 border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center text-[10px] text-slate-400 text-center px-1">
                No Logo
              </div>
            )}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                {isAdmin && (
                  <label
                    className={`btn-pos-gradient px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer ${
                      logoUploading ? 'opacity-60 pointer-events-none' : ''
                    }`}
                  >
                    {logoUploading ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4" />
                    )}
                    <span>{settings.logoDataUrl ? 'Replace Restaurant Logo' : 'Upload Restaurant Logo'}</span>
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,.svg,image/jpeg,image/png,image/webp,image/svg+xml"
                      onChange={handleLogoUpload}
                      disabled={logoUploading}
                      className="hidden"
                    />
                  </label>
                )}
                {isAdmin && settings.logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setConfirmRemoveOpen(true)}
                    className="px-3 py-2 rounded-xl border border-rose-300 dark:border-rose-800 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove Logo</span>
                  </button>
                )}
              </div>
              <div className="text-[11px] text-slate-500">
                Permanent server storage · PNG, JPG, JPEG, WEBP, SVG · Max {logoMeta.maxLogoSizeMb} MB
                {logoMeta.sizeBytes > 0 ? ` · Saved: ${logoMeta.originalName || logoMeta.fileName} (${formatBytes(logoMeta.sizeBytes)})` : ''}
              </div>
            </div>
          </div>

          {logoUploading && (
            <div className="max-w-md space-y-1">
              <div className="flex justify-between text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                <span>Saving permanently across all devices...</span>
                <span className="font-mono-num">{logoProgress}%</span>
              </div>
              <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all duration-200"
                  style={{ width: `${logoProgress}%` }}
                />
              </div>
            </div>
          )}

          {logoError && (
            <div className="max-w-md rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 flex items-center justify-between gap-2 text-xs text-rose-700 dark:text-rose-300">
              <span>{logoError}</span>
              {failedLogoFile && (
                <button
                  type="button"
                  onClick={() => void performLogoUpload(failedLogoFile)}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer shrink-0"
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
                  This will permanently remove the saved logo from the server and all connected devices and receipts.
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
                    {removingLogo ? 'Removing...' : 'Yes, Remove Logo'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Color Themes & Modes */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-6 space-y-5">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <h3 className="font-display font-bold text-lg flex items-center gap-2">
            <Palette className="w-5 h-5 text-violet-500" /> Theme & Appearance
          </h3>
          <button
            type="button"
            onClick={() => updateSettings({ darkMode: !settings.darkMode })}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
          >
            {settings.darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {THEME_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() =>
                updateSettings({
                  themeId: preset.id,
                  customPrimary: preset.primary,
                  customAccentStart: preset.accentStart,
                  customAccentEnd: preset.accentEnd,
                })
              }
              className={`rounded-xl border p-3 text-left space-y-2 cursor-pointer transition-all ${
                settings.themeId === preset.id
                  ? 'border-blue-500 ring-2 ring-blue-500/20'
                  : 'border-slate-200 dark:border-slate-700'
              }`}
            >
              <div className="flex gap-1.5">
                <span className="w-6 h-6 rounded-full" style={{ background: preset.primary }} />
                <span className="w-6 h-6 rounded-full" style={{ background: preset.accentStart }} />
                <span className="w-6 h-6 rounded-full" style={{ background: preset.accentEnd }} />
              </div>
              <div className="text-xs font-semibold">{preset.name}</div>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <label className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-700 p-3">
            <span>Primary Color</span>
            <input type="color" value={settings.customPrimary} onChange={(e) => updateSettings({ customPrimary: e.target.value, themeId: 'custom' })} />
          </label>
          <label className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-700 p-3">
            <span>Gradient Start</span>
            <input type="color" value={settings.customAccentStart} onChange={(e) => updateSettings({ customAccentStart: e.target.value, themeId: 'custom' })} />
          </label>
          <label className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-700 p-3">
            <span>Gradient End</span>
            <input type="color" value={settings.customAccentEnd} onChange={(e) => updateSettings({ customAccentEnd: e.target.value, themeId: 'custom' })} />
          </label>
        </div>
      </div>

      {/* Table Grid Layout (99 Tables · 6 / 7 / 8 Columns) */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-lg flex items-center gap-2">
              <LayoutGrid className="w-5 h-5 text-blue-500" /> Tables Grid Layout (99 Tables)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Currently configured with <span className="font-semibold text-slate-900 dark:text-white">{tables.length}</span> tables. Choose how many tables appear per row on desktop screens.
            </p>
          </div>
          {isAdmin && tables.length < 99 && (
            <button
              type="button"
              onClick={() => ensureAll99Tables()}
              className="btn-pos-gradient px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
            >
              Ensure 99 Tables (T-01..T-99)
            </button>
          )}
        </div>
        <div className="grid grid-cols-3 gap-3 max-w-md">
          {([6, 7, 8] as TableGridColumns[]).map((cols) => {
            const active = activeGridColumns === cols;
            return (
              <button
                key={cols}
                type="button"
                disabled={!isAdmin}
                onClick={() => updateTableLayoutConfig({ gridColumns: cols })}
                className={`py-3 px-3 rounded-xl border text-center transition-all cursor-pointer disabled:opacity-60 ${
                  active
                    ? 'border-blue-600 bg-blue-600 text-white shadow-sm'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-400'
                }`}
              >
                <div className="font-display font-bold text-lg leading-none">{cols}</div>
                <div className={`text-[10.5px] font-semibold mt-1 ${active ? 'text-blue-100' : 'text-slate-500'}`}>
                  Tables / Row
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Currency, Tax, Printing */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-6 space-y-5">
        <h3 className="font-display font-bold text-lg">Currency, Tax & Printing</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          <label className="space-y-1">
            <span className="text-xs text-slate-500">Primary Currency</span>
            <select
              value={settings.currency}
              onChange={(e) => updateSettings({ currency: e.target.value as CurrencyCode })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            >
              <option value="USD">USD ($)</option>
              <option value="SLSH">SLSH</option>
              <option value="SOS">SOS</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-xs text-slate-500">Daily Exchange Rate (1 USD)</span>
            <input
              type="number"
              value={settings.exchangeRate}
              onChange={(e) => updateSettings({ exchangeRate: Math.max(1, Number(e.target.value) || 1) })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-slate-500">Tax Rate (%)</span>
            <input
              type="number"
              step="0.5"
              min={0}
              max={50}
              value={settings.taxRate}
              onChange={(e) => updateSettings({ taxRate: Math.max(0, Number(e.target.value) || 0) })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
            />
          </label>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
          <label className="space-y-1">
            <span className="text-xs text-slate-500">Receipt Header</span>
            <input
              value={settings.receiptHeader}
              onChange={(e) => updateSettings({ receiptHeader: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-slate-500">Receipt Footer</span>
            <input
              value={settings.receiptFooter}
              onChange={(e) => updateSettings({ receiptFooter: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            />
          </label>
        </div>
      </div>

      {/* Special Terminal PINs */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-6 space-y-4">
        <h3 className="font-display font-bold text-lg flex items-center gap-2">
          <Shield className="w-5 h-5 text-blue-500" /> Terminal Security PINs
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div className="flex gap-2">
            <input
              type="password"
              value={centralPin}
              onChange={(e) => setCentralPin(e.target.value)}
              placeholder="New Central Station PIN"
              className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            />
            <button
              type="button"
              onClick={() => {
                if (centralPin.length < 4) return;
                updateSpecialPin('central', centralPin);
                setCentralPin('');
              }}
              className="btn-pos-gradient px-4 rounded-xl text-xs font-semibold cursor-pointer"
            >
              Update
            </button>
          </div>
          <div className="flex gap-2">
            <input
              type="password"
              value={viewPrintPin}
              onChange={(e) => setViewPrintPin(e.target.value)}
              placeholder="New View & Print PIN"
              className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            />
            <button
              type="button"
              onClick={() => {
                if (viewPrintPin.length < 4) return;
                updateSpecialPin('viewPrint', viewPrintPin);
                setViewPrintPin('');
              }}
              className="btn-pos-gradient px-4 rounded-xl text-xs font-semibold cursor-pointer"
            >
              Update
            </button>
          </div>
        </div>
      </div>
        </>
      )}
    </div>
  );
};
