import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Edit3,
  Globe2,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { getBuiltInDictionary, TRANSLATION_KEYS } from '../../lib/i18n';
import { DEFAULT_LANGUAGES, LanguageOption } from '../../types/pos';

export const LanguageSettingsModule: React.FC = () => {
  const { state, currentStaff, cloudSyncActive, updateSettings, showToast } = usePOS();
  const { settings, auditLogs } = state;

  const isAdmin = currentStaff?.role === 'admin';
  const languages = settings.availableLanguages?.length ? settings.availableLanguages : DEFAULT_LANGUAGES;
  const customTranslations = settings.customTranslations || {};

  // Add Language form
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newNative, setNewNative] = useState('');
  const [newDir, setNewDir] = useState<'ltr' | 'rtl'>('ltr');

  // Edit Language modal
  const [editingLang, setEditingLang] = useState<LanguageOption | null>(null);

  // Translation Editor
  const [selectedLangCode, setSelectedLangCode] = useState<string>(settings.language || 'en');
  const [keySearch, setKeySearch] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const activeTranslationLang = useMemo(
    () => languages.find((l) => l.code === selectedLangCode) || languages[0],
    [languages, selectedLangCode]
  );

  const builtInForSelected = useMemo(
    () => getBuiltInDictionary(activeTranslationLang.code),
    [activeTranslationLang.code]
  );

  const englishDefaults = useMemo(() => getBuiltInDictionary('en'), []);

  const filteredKeys = useMemo(() => {
    const q = keySearch.trim().toLowerCase();
    if (!q) return TRANSLATION_KEYS;
    return TRANSLATION_KEYS.filter((k) => {
      const currentVal =
        customTranslations[activeTranslationLang.code]?.[k] ??
        builtInForSelected[k] ??
        englishDefaults[k] ??
        '';
      return (
        k.toLowerCase().includes(q) ||
        englishDefaults[k]?.toLowerCase().includes(q) ||
        currentVal.toLowerCase().includes(q)
      );
    });
  }, [keySearch, activeTranslationLang.code, customTranslations, builtInForSelected, englishDefaults]);

  const langLogs = useMemo(
    () => auditLogs.filter((l) => l.module === 'Languages').slice(0, 8),
    [auditLogs]
  );

  // Strict defense-in-depth guard: only Admin can view or mutate language settings
  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/35 p-8 text-center space-y-3">
        <ShieldAlert className="w-8 h-8 text-rose-600 dark:text-rose-400 mx-auto" />
        <h2 className="font-display font-bold text-lg text-rose-900 dark:text-rose-200">
          Admin Permission Required
        </h2>
        <p className="text-xs sm:text-sm text-rose-700 dark:text-rose-300 max-w-md mx-auto">
          System language settings and translations are restricted exclusively to Admin accounts.
        </p>
      </div>
    );
  }

  const handleSetDefaultLanguage = (code: string) => {
    const target = languages.find((l) => l.code === code);
    if (!target || !target.enabled) {
      showToast('Enable this language before setting it as the system default.', 'error');
      return;
    }
    updateSettings({ language: code });
    setSelectedLangCode(code);
    showToast(`System default language changed to ${target.name}`, 'success');
  };

  const handleAddLanguage = (e: React.FormEvent) => {
    e.preventDefault();
    const code = newCode.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const name = newName.trim();
    const nativeName = newNative.trim() || name;

    if (!code || code.length < 2 || code.length > 10) {
      showToast('Enter a valid language code (2–10 letters, e.g. fr, sw, tr).', 'error');
      return;
    }
    if (!name) {
      showToast('Enter a language display name.', 'error');
      return;
    }
    if (languages.some((l) => l.code.toLowerCase() === code)) {
      showToast(`Language code "${code}" already exists.`, 'error');
      return;
    }

    const nextLangs: LanguageOption[] = [
      ...languages,
      { code, name, nativeName, dir: newDir, enabled: true, builtIn: false },
    ];
    updateSettings({ availableLanguages: nextLangs });
    setSelectedLangCode(code);
    setNewCode('');
    setNewName('');
    setNewNative('');
    setNewDir('ltr');
    showToast(`Added language: ${name} (${code.toUpperCase()})`, 'success');
  };

  const handleSaveEditLanguage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLang || !editingLang.name.trim()) return;
    if (editingLang.code === settings.language && !editingLang.enabled) {
      showToast('Cannot disable the active default system language.', 'error');
      return;
    }
    const nextLangs = languages.map((l) =>
      l.code === editingLang.code
        ? {
            ...l,
            name: editingLang.name.trim(),
            nativeName: editingLang.nativeName.trim() || editingLang.name.trim(),
            dir: editingLang.dir,
            enabled: editingLang.enabled,
          }
        : l
    );
    updateSettings({ availableLanguages: nextLangs });
    setEditingLang(null);
    showToast(`Updated ${editingLang.name}`, 'success');
  };

  const handleDeleteLanguage = (lang: LanguageOption) => {
    if (lang.builtIn) {
      showToast('Built-in system languages cannot be deleted. You can disable them instead.', 'error');
      return;
    }
    if (lang.code === settings.language) {
      showToast('Change the default system language before deleting this language.', 'error');
      return;
    }
    const nextLangs = languages.filter((l) => l.code !== lang.code);
    const nextTrans = { ...customTranslations };
    delete nextTrans[lang.code];
    updateSettings({ availableLanguages: nextLangs, customTranslations: nextTrans });
    if (selectedLangCode === lang.code) setSelectedLangCode(settings.language);
    showToast(`Removed language ${lang.name}`, 'success');
  };

  const handleToggleEnabled = (lang: LanguageOption) => {
    if (lang.code === settings.language && lang.enabled) {
      showToast('Cannot disable the currently active default language.', 'error');
      return;
    }
    const nextLangs = languages.map((l) =>
      l.code === lang.code ? { ...l, enabled: !l.enabled } : l
    );
    updateSettings({ availableLanguages: nextLangs });
    showToast(`${lang.name} ${lang.enabled ? 'disabled' : 'enabled'}`, 'info');
  };

  const getDraftKey = (langCode: string, key: string) => `${langCode}::${key}`;

  const handleSaveTranslationKey = (key: string) => {
    const dk = getDraftKey(activeTranslationLang.code, key);
    const value = (drafts[dk] ?? '').trim();
    const langOverrides = { ...(customTranslations[activeTranslationLang.code] || {}) };
    if (value) {
      langOverrides[key] = value;
    } else {
      delete langOverrides[key];
    }
    const nextTrans = {
      ...customTranslations,
      [activeTranslationLang.code]: langOverrides,
    };
    updateSettings({ customTranslations: nextTrans });
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[dk];
      return next;
    });
    showToast(`Updated "${key}" for ${activeTranslationLang.name}`, 'success');
  };

  const handleResetTranslationKey = (key: string) => {
    const dk = getDraftKey(activeTranslationLang.code, key);
    const langOverrides = { ...(customTranslations[activeTranslationLang.code] || {}) };
    delete langOverrides[key];
    const nextTrans = {
      ...customTranslations,
      [activeTranslationLang.code]: langOverrides,
    };
    updateSettings({ customTranslations: nextTrans });
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[dk];
      return next;
    });
    showToast(`Reset "${key}" to default`, 'info');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold flex items-center gap-2.5">
            <Globe2 className="w-6 h-6 text-blue-600 dark:text-blue-400" />
            <span>Language Settings (Admin Only)</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Select the default POS language, manage available languages, and edit translations. Changes sync across all connected devices in real time.
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300 text-xs font-semibold shrink-0">
          <Cloud className="w-3.5 h-3.5" />
          {cloudSyncActive ? 'Firestore Real-Time Sync' : 'Live Terminal Sync'}
        </span>
      </div>

      {/* Active / Default System Language Selection */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h2 className="font-display font-bold text-base">Default System Language</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Applies instantly across Login, Waiter, Tables, POS, Cashier, Kitchen, Barista, Central Station, and View & Print screens.
            </p>
          </div>
          <span className="text-xs font-mono-num font-bold px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 uppercase">
            Active: {settings.language}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {languages.map((lang) => {
            const isActive = settings.language === lang.code;
            const overrideCount = Object.keys(customTranslations[lang.code] || {}).length;
            return (
              <div
                key={lang.code}
                className={`rounded-2xl border p-4 space-y-3 transition-all ${
                  isActive
                    ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/30 shadow-sm'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-display font-bold text-base">{lang.name}</span>
                      <span className="font-mono-num text-[11px] font-semibold uppercase text-slate-500">
                        {lang.code}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {lang.nativeName} · {lang.dir.toUpperCase()}
                      {overrideCount > 0 ? ` · ${overrideCount} custom` : ''}
                    </div>
                  </div>
                  {isActive && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Default
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap pt-1">
                  {!isActive && (
                    <button
                      type="button"
                      disabled={!lang.enabled}
                      onClick={() => handleSetDefaultLanguage(lang.code)}
                      className="btn-pos-gradient px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-45 cursor-pointer"
                    >
                      Set Default
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleToggleEnabled(lang)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                      lang.enabled
                        ? 'border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-300'
                        : 'border-amber-400 text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {lang.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                  <button
                    type="button"
                    title="Edit Language"
                    onClick={() => setEditingLang({ ...lang })}
                    className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer ml-auto"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  {!lang.builtIn && !isActive && (
                    <button
                      type="button"
                      title="Delete Custom Language"
                      onClick={() => handleDeleteLanguage(lang)}
                      className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/50 text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Add New Custom Language */}
      <form
        onSubmit={handleAddLanguage}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 sm:p-6 space-y-4"
      >
        <h2 className="font-display font-bold text-base">Add New Language</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs sm:text-sm">
          <input
            required
            value={newCode}
            onChange={(e) => setNewCode(e.target.value)}
            placeholder="Code (e.g. fr, sw)"
            maxLength={10}
            className="px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
          />
          <input
            required
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Name (e.g. French)"
            className="px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
          />
          <input
            value={newNative}
            onChange={(e) => setNewNative(e.target.value)}
            placeholder="Native (e.g. Français)"
            className="px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
          />
          <select
            value={newDir}
            onChange={(e) => setNewDir(e.target.value as 'ltr' | 'rtl')}
            className="px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
          >
            <option value="ltr">LTR (Left-to-Right)</option>
            <option value="rtl">RTL (Right-to-Left)</option>
          </select>
          <button
            type="submit"
            className="btn-pos-gradient px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Language</span>
          </button>
        </div>
      </form>

      {/* Translations Manager */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-base">Manage Translations</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Customize interface text for any language. Updates take effect immediately across all connected devices.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={activeTranslationLang.code}
              onChange={(e) => setSelectedLangCode(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold"
            >
              {languages.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name} ({l.code.toUpperCase()})
                </option>
              ))}
            </select>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={keySearch}
                onChange={(e) => setKeySearch(e.target.value)}
                placeholder="Search label or key..."
                className="pl-8 pr-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs w-52"
              />
            </div>
          </div>
        </div>

        <div className="max-h-[420px] overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
          {filteredKeys.map((key) => {
            const dk = getDraftKey(activeTranslationLang.code, key);
            const hasOverride = Boolean(customTranslations[activeTranslationLang.code]?.[key]);
            const savedValue =
              customTranslations[activeTranslationLang.code]?.[key] ??
              builtInForSelected[key] ??
              englishDefaults[key] ??
              '';
            const value = dk in drafts ? drafts[dk] : savedValue;
            const dirty = dk in drafts && drafts[dk] !== savedValue;

            return (
              <div
                key={key}
                className="p-3 flex flex-col sm:flex-row sm:items-center gap-2.5 text-xs"
              >
                <div className="sm:w-52 shrink-0 min-w-0">
                  <div className="font-mono-num font-semibold text-slate-700 dark:text-slate-200 truncate">
                    {key}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    EN: {englishDefaults[key]}
                  </div>
                </div>
                <input
                  type="text"
                  dir={activeTranslationLang.dir}
                  value={value}
                  onChange={(e) => setDrafts((prev) => ({ ...prev, [dk]: e.target.value }))}
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                />
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={!dirty}
                    onClick={() => handleSaveTranslationKey(key)}
                    className="btn-pos-gradient px-3 py-1.5 rounded-lg font-semibold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save</span>
                  </button>
                  {hasOverride && (
                    <button
                      type="button"
                      title="Reset to default"
                      onClick={() => handleResetTranslationKey(key)}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Language Change Audit History */}
      {langLogs.length > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-3">
          <h3 className="font-display font-bold text-sm">Recent Language Changes</h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {langLogs.map((log) => (
              <div key={log.id} className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <div>
                  <span className="font-semibold">{log.action}</span>{' '}
                  <span className="text-slate-500">by {log.actorName} — {log.details}</span>
                </div>
                <span className="font-mono-num text-[11px] text-slate-400">
                  {new Date(log.createdAt).toLocaleString([], {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Edit Language Modal */}
      {editingLang && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSaveEditLanguage}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg">
                Edit Language ({editingLang.code.toUpperCase()})
              </h3>
              <button
                type="button"
                onClick={() => setEditingLang(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-sm">
              <label className="block space-y-1">
                <span className="text-xs text-slate-500">Display Name</span>
                <input
                  required
                  value={editingLang.name}
                  onChange={(e) => setEditingLang({ ...editingLang, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-500">Native Name</span>
                <input
                  value={editingLang.nativeName}
                  onChange={(e) => setEditingLang({ ...editingLang, nativeName: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-500">Text Direction</span>
                <select
                  value={editingLang.dir}
                  onChange={(e) => setEditingLang({ ...editingLang, dir: e.target.value as 'ltr' | 'rtl' })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                >
                  <option value="ltr">LTR (Left-to-Right)</option>
                  <option value="rtl">RTL (Right-to-Left)</option>
                </select>
              </label>
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={editingLang.enabled}
                  disabled={editingLang.code === settings.language}
                  onChange={(e) => setEditingLang({ ...editingLang, enabled: e.target.checked })}
                />
                <span>Enabled (available for system use)</span>
              </label>
            </div>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEditingLang(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 btn-pos-gradient py-2.5 rounded-xl text-sm font-semibold cursor-pointer"
              >
                Save Language
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
