import React, { useState } from 'react';
import { Check, LayoutTemplate, Palette, RotateCcw, Save, Trash2, X } from 'lucide-react';
import { TableLayoutConfig, TableLayoutTemplate, TableThemeId } from '../../types/pos';
import {
  ALL_TABLE_STATUSES,
  DEFAULT_TABLE_STATUS_COLORS,
  getEffectiveTableTheme,
  TABLE_STATUS_LABELS,
  TABLE_THEMES,
} from '../../lib/tableDesign';

interface TableCustomizeDrawerProps {
  open: boolean;
  onClose: () => void;
  layoutConfig: TableLayoutConfig;
  templates: TableLayoutTemplate[];
  canManageTables: boolean;
  onUpdateConfig: (patch: Partial<TableLayoutConfig>) => void;
  onSaveTemplate: (name: string) => void;
  onApplyTemplate: (templateId: string) => void;
  onDeleteTemplate: (templateId: string) => void;
}

export const TableCustomizeDrawer: React.FC<TableCustomizeDrawerProps> = ({
  open,
  onClose,
  layoutConfig,
  templates,
  canManageTables,
  onUpdateConfig,
  onSaveTemplate,
  onApplyTemplate,
  onDeleteTemplate,
}) => {
  const [templateName, setTemplateName] = useState('');
  if (!open) return null;

  const activeTheme = getEffectiveTableTheme(layoutConfig);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = templateName.trim();
    if (!trimmed) return;
    onSaveTemplate(trimmed);
    setTemplateName('');
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs">
      <div className="w-full max-w-md h-full bg-white dark:bg-[#0E172E] border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Palette className="w-5 h-5 text-blue-500" />
            <div>
              <h3 className="font-display font-bold text-base">Customize Floor Design</h3>
              <p className="text-[11px] text-slate-500">
                Themes, status colors & layout templates sync to all devices
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6 text-xs">
          {/* Themes */}
          <section className="space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Design Themes
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(TABLE_THEMES) as TableThemeId[]).map((tid) => {
                const t = TABLE_THEMES[tid];
                const selected = layoutConfig.themeId === tid;
                return (
                  <button
                    key={tid}
                    type="button"
                    disabled={!canManageTables}
                    onClick={() => onUpdateConfig({ themeId: tid })}
                    className={`relative rounded-xl border p-2.5 text-left transition-all cursor-pointer disabled:opacity-60 ${
                      selected
                        ? 'border-blue-500 ring-2 ring-blue-500/30'
                        : 'border-slate-200 dark:border-slate-700 hover:border-slate-400'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <span
                        className="w-4 h-4 rounded-md border border-black/15"
                        style={{ backgroundColor: tid === 'custom' ? activeTheme.canvasBg : t.canvasBg }}
                      />
                      <span
                        className="w-4 h-4 rounded-md border border-black/15"
                        style={{ backgroundColor: tid === 'custom' ? activeTheme.accent : t.accent }}
                      />
                      {selected && <Check className="w-3.5 h-3.5 text-blue-500 ml-auto" />}
                    </div>
                    <div className="font-bold text-[11px]">{t.name}</div>
                    <div className="text-[10px] text-slate-500 truncate">{t.description}</div>
                  </button>
                );
              })}
            </div>

            {layoutConfig.themeId === 'custom' && canManageTables && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-3 space-y-2">
                <div className="font-bold text-[11px]">Custom Theme Colors</div>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ['canvasBg', 'Canvas BG'],
                      ['canvasGrid', 'Grid Dots'],
                      ['cardBg', 'Table Fill'],
                      ['cardText', 'Table Text'],
                      ['accent', 'Accent'],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="flex items-center justify-between gap-2 bg-white dark:bg-slate-800 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
                      <span className="text-[10.5px] font-medium">{label}</span>
                      <input
                        type="color"
                        value={activeTheme[key]}
                        onChange={(e) =>
                          onUpdateConfig({
                            themeId: 'custom',
                            customTheme: {
                              canvasBg: activeTheme.canvasBg,
                              canvasGrid: activeTheme.canvasGrid,
                              cardBg: activeTheme.cardBg,
                              cardText: activeTheme.cardText,
                              accent: activeTheme.accent,
                              isDark: activeTheme.isDark,
                              [key]: e.target.value,
                            },
                          })
                        }
                        className="w-6 h-6 rounded border-0 cursor-pointer bg-transparent"
                      />
                    </label>
                  ))}
                  <label className="flex items-center justify-between gap-2 bg-white dark:bg-slate-800 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
                    <span className="text-[10.5px] font-medium">Dark Base</span>
                    <input
                      type="checkbox"
                      checked={activeTheme.isDark}
                      onChange={(e) =>
                        onUpdateConfig({
                          themeId: 'custom',
                          customTheme: {
                            canvasBg: activeTheme.canvasBg,
                            canvasGrid: activeTheme.canvasGrid,
                            cardBg: activeTheme.cardBg,
                            cardText: activeTheme.cardText,
                            accent: activeTheme.accent,
                            isDark: e.target.checked,
                          },
                        })
                      }
                    />
                  </label>
                </div>
              </div>
            )}
          </section>

          {/* Status Colors */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Table Status Colors (7)
              </span>
              {canManageTables && (
                <button
                  type="button"
                  onClick={() => onUpdateConfig({ statusColors: { ...DEFAULT_TABLE_STATUS_COLORS } })}
                  className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" /> Reset Defaults
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {ALL_TABLE_STATUSES.map((st) => (
                <div
                  key={st}
                  className="flex items-center justify-between px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: layoutConfig.statusColors[st] }}
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-[11px] leading-tight">
                        {TABLE_STATUS_LABELS[st].label}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate">
                        {TABLE_STATUS_LABELS[st].description}
                      </div>
                    </div>
                  </div>
                  <input
                    type="color"
                    disabled={!canManageTables}
                    value={layoutConfig.statusColors[st]}
                    onChange={(e) =>
                      onUpdateConfig({
                        statusColors: {
                          ...layoutConfig.statusColors,
                          [st]: e.target.value,
                        },
                      })
                    }
                    className="w-7 h-7 rounded border-0 cursor-pointer bg-transparent disabled:opacity-50"
                  />
                </div>
              ))}
            </div>
          </section>

          {/* Display Options */}
          <section className="space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Floor Plan &amp; Grid Options
            </div>
            <div className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 space-y-2">
              <div>
                <div className="font-semibold text-[11px]">Tables Per Row (Grid View)</div>
                <div className="text-[10px] text-slate-500">Switch between 6, 7, or 8 compact cards per row on desktop</div>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {([6, 7, 8] as const).map((cols) => {
                  const active = (layoutConfig.gridColumns || 6) === cols;
                  return (
                    <button
                      key={cols}
                      type="button"
                      disabled={!canManageTables}
                      onClick={() => onUpdateConfig({ gridColumns: cols })}
                      className={`py-2 rounded-lg text-[11px] font-bold border transition-all cursor-pointer disabled:opacity-60 ${
                        active
                          ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                          : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-blue-400'
                      }`}
                    >
                      {cols} Columns
                    </button>
                  );
                })}
              </div>
            </div>
            {(
              [
                ['snapToGrid', 'Snap to Grid', 'Align dragged tables neatly to 16px grid'],
                ['showChairs', 'Show Chair Seating', 'Draw chairs dynamically around each table shape'],
                ['showLiveBill', 'Show Live Bill & Time', 'Display bill total, start time & elapsed duration on tables'],
              ] as const
            ).map(([key, title, desc]) => (
              <label
                key={key}
                className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 cursor-pointer"
              >
                <div>
                  <div className="font-semibold text-[11px]">{title}</div>
                  <div className="text-[10px] text-slate-500">{desc}</div>
                </div>
                <input
                  type="checkbox"
                  checked={layoutConfig[key]}
                  onChange={(e) => onUpdateConfig({ [key]: e.target.checked })}
                  className="w-4 h-4 accent-blue-600"
                />
              </label>
            ))}
          </section>

          {/* Layout Templates */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <LayoutTemplate className="w-3.5 h-3.5" />
              <span>Saved Layout Templates</span>
            </div>
            {canManageTables && (
              <form onSubmit={handleSave} className="flex gap-2">
                <input
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  placeholder="Template name (e.g. Weekend VIP)"
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                />
                <button
                  type="submit"
                  className="btn-pos-gradient px-3 py-2 rounded-xl font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" /> Save
                </button>
              </form>
            )}
            <div className="space-y-2">
              {templates.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-3 text-center text-[11px] text-slate-500">
                  No layout templates saved yet. Switching templates never loses active orders.
                </div>
              ) : (
                templates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[11px] truncate">{tpl.name}</div>
                      <div className="text-[10px] text-slate-500">
                        {tpl.tables.length} tables · {new Date(tpl.createdAt).toLocaleDateString()}
                      </div>
                    </div>
                    {canManageTables && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onApplyTemplate(tpl.id)}
                          className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-bold text-[10.5px] cursor-pointer"
                        >
                          Apply
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteTemplate(tpl.id)}
                          className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-500 cursor-pointer"
                          title="Delete template"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
