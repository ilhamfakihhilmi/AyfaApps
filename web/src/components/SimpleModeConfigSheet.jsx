import { RotateCcw, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useApp } from '../app/AppContext';
import {
  SIMPLE_BERANDA_CATALOG,
  SIMPLE_EXTRAS_CATALOG,
  SIMPLE_KEUANGAN_TAB_CATALOG,
  SIMPLE_MODE_PRESETS,
  SIMPLE_NAV_CATALOG,
} from '../lib/simpleModeConfig';
import { BottomSheet } from './BottomSheet';
import { Badge, Button } from './UI';

function ToggleGroup({ title, items, values, onToggle }) {
  return (
    <div className="space-y-1.5">
      <p className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500 dark:text-slate-400 px-0.5">
        {title}
      </p>
      <div className="rounded-2xl border border-slate-200/80 dark:border-dark-border bg-white dark:bg-dark-bg divide-y divide-slate-100 dark:divide-dark-border overflow-hidden">
        {items.map((item) => {
          const checked = item.locked ? true : Boolean(values?.[item.id]);
          return (
            <label
              key={item.id}
              className={`flex items-center justify-between gap-3 px-3.5 py-2.5 min-h-[48px] ${
                item.locked ? 'opacity-80 cursor-default' : 'cursor-pointer active:bg-cream/60 dark:active:bg-dark-card/60'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                    {item.label}
                  </span>
                  {item.locked && <Badge tone="teal">Utama</Badge>}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  {item.desc}
                </p>
              </div>
              <input
                type="checkbox"
                checked={checked}
                disabled={Boolean(item.locked)}
                onChange={(e) => {
                  if (!item.locked) onToggle(item.id, e.target.checked);
                }}
                className="w-5 h-5 accent-teal-deep rounded shrink-0"
              />
            </label>
          );
        })}
      </div>
    </div>
  );
}

export function SimpleModeConfigSheet({ open, onClose }) {
  const {
    simpleMode,
    toggleSimpleMode,
    simpleModeConfig,
    updateSimpleModeConfig,
    resetSimpleModeConfig,
    toast,
  } = useApp();

  const toggleInGroup = (group, id, checked) => {
    updateSimpleModeConfig((prev) => ({
      ...prev,
      [group]: {
        ...(prev?.[group] || {}),
        [id]: checked,
      },
    }));
  };

  const applyPreset = (preset) => {
    updateSimpleModeConfig(preset.config);
    toast(`Preset "${preset.label}" diterapkan.`, 'success');
  };

  return (
    <BottomSheet open={open} onClose={onClose} title="Atur Menu Mode Simpel">
      <div className="space-y-4">
        {!simpleMode ? (
          <div className="rounded-2xl border border-coral/35 bg-coral-soft/60 dark:bg-coral/15 p-3 flex items-center justify-between gap-2.5">
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">Mode Simpel sedang nonaktif</p>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                Pilih menu favoritmu lalu aktifkan kapan saja.
              </p>
            </div>
            <Button
              type="button"
              variant="coral"
              onClick={toggleSimpleMode}
              className="shrink-0 min-h-[40px] px-3 text-xs"
            >
              <Sparkles className="w-3.5 h-3.5" /> Aktifkan
            </Button>
          </div>
        ) : (
          <div className="rounded-2xl border border-teal-deep/20 bg-teal-soft/55 dark:bg-teal-deep/25 px-3.5 py-2.5 flex items-center gap-2 text-[11px] text-teal-deep dark:text-teal-200 font-semibold">
            <SlidersHorizontal className="w-4 h-4 shrink-0" />
            Perubahan langsung diterapkan ke menu &amp; tampilan Mode Simpel.
          </div>
        )}

        {/* Quick Presets */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500 dark:text-slate-400 px-0.5">
            Preset Cepat
          </p>
          <div className="flex flex-wrap gap-1.5">
            {SIMPLE_MODE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset)}
                className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-dark-bg border border-teal-deep/25 text-[11px] font-bold text-teal-deep dark:text-teal-200 hover:bg-teal-soft/50 active:scale-[0.98] transition-all"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <ToggleGroup
          title="Menu Navigasi Bawah"
          items={SIMPLE_NAV_CATALOG}
          values={simpleModeConfig?.nav}
          onToggle={(id, checked) => toggleInGroup('nav', id, checked)}
        />

        <ToggleGroup
          title="Tab Halaman Keuangan"
          items={SIMPLE_KEUANGAN_TAB_CATALOG}
          values={simpleModeConfig?.keuanganTabs}
          onToggle={(id, checked) => toggleInGroup('keuanganTabs', id, checked)}
        />

        <ToggleGroup
          title="Kartu di Beranda"
          items={SIMPLE_BERANDA_CATALOG}
          values={simpleModeConfig?.berandaSections}
          onToggle={(id, checked) => toggleInGroup('berandaSections', id, checked)}
        />

        <ToggleGroup
          title="Header & Catat Cepat"
          items={SIMPLE_EXTRAS_CATALOG}
          values={simpleModeConfig?.extras}
          onToggle={(id, checked) => toggleInGroup('extras', id, checked)}
        />

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <Button
            type="button"
            variant="soft"
            onClick={resetSimpleModeConfig}
            className="min-h-[44px] text-xs"
          >
            <RotateCcw className="w-4 h-4" /> Reset Default
          </Button>
          <Button type="button" onClick={onClose} className="min-h-[44px] text-xs">
            Selesai
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}
