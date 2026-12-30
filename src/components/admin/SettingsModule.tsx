import React, { useState } from 'react';
import { Palette, Receipt, Shield, Upload } from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { CurrencyCode, THEME_PRESETS } from '../../types/pos';
import { ReceiptDesignModule } from './ReceiptDesignModule';
import { processUploadedImageFile } from '../../lib/mediaStorage';

export const SettingsModule: React.FC = () => {
  const { state, currentStaff, updateSettings, updateSpecialPin, upsertMediaAsset, showToast } = usePOS();
  const { settings } = state;
  const isAdmin = currentStaff?.role === 'admin';

  const [section, setSection] = useState<'general' | 'receipts'>('general');
  const [centralPin, setCentralPin] = useState('');
  const [viewPrintPin, setViewPrintPin] = useState('');

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const processed = await processUploadedImageFile(file, { maxWidth: 1024, maxHeight: 1024, quality: 0.9 });
      const now = new Date().toISOString();
      await upsertMediaAsset(
        {
          id: `med-logo-${Date.now()}`,
          name: file.name,
          mimeType: processed.mimeType,
          category: 'logo',
          originalSize: processed.originalSize,
          optimizedSize: processed.optimizedSize,
          width: processed.width,
          height: processed.height,
          chunkCount: 1,
          thumbnailUrl: processed.thumbnailUrl,
          uploadedBy: currentStaff?.name || 'Admin',
          createdAt: now,
          updatedAt: now,
        },
        processed.dataUrl
      );
      updateSettings({ logoDataUrl: processed.thumbnailUrl });
      showToast('Restaurant logo optimized & updated across all terminals', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not upload logo.', 'error');
    } finally {
      e.target.value = '';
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

        <div className="flex flex-wrap items-center gap-4 pt-2">
          {settings.logoDataUrl && (
            <img src={settings.logoDataUrl} alt="Logo" className="w-16 h-16 rounded-xl object-contain bg-slate-100 dark:bg-slate-800 p-1" />
          )}
          <label className="btn-pos-gradient px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>Upload Restaurant Logo</span>
            <input type="file" accept=".jpg,.jpeg,.png,.webp,.svg,image/jpeg,image/png,image/webp,image/svg+xml" onChange={handleLogoUpload} className="hidden" />
          </label>
          {settings.logoDataUrl && (
            <button
              type="button"
              onClick={() => updateSettings({ logoDataUrl: '' })}
              className="text-xs text-rose-500 hover:underline cursor-pointer"
            >
              Remove Logo
            </button>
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
