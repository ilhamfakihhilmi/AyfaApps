import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  Search,
  Star,
  WifiOff,
} from 'lucide-react';
import { Badge, Card } from '../../components/UI';

const DEFAULT_DOA_SOURCE = 'Hisnul Muslim & Doa Harian Shahih (via EQuran.id API)';

export function DoaSection({
  doas = [],
  doaSource,
  doaOfflineFallback,
  loadingDoas,
  favoriteDoaIds = [],
  onToggleFavorite,
  toast,
}) {
  const [query, setQuery] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('Semua');
  const [expandedId, setExpandedId] = useState(null);
  const [fontSize, setFontSize] = useState(24);

  const favSet = useMemo(() => new Set(favoriteDoaIds.map(Number)), [favoriteDoaIds]);

  const groups = useMemo(() => {
    const uniq = Array.from(new Set(doas.map((d) => d.grup).filter(Boolean)));
    return ['Semua', 'Favorit', ...uniq];
  }, [doas]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return doas.filter((d) => {
      if (selectedGroup === 'Favorit' && !favSet.has(Number(d.id))) return false;
      if (selectedGroup !== 'Semua' && selectedGroup !== 'Favorit' && d.grup !== selectedGroup) return false;
      if (!q) return true;
      const inTags = Array.isArray(d.tag) && d.tag.some((t) => String(t).toLowerCase().includes(q));
      return (
        (d.nama || '').toLowerCase().includes(q) ||
        (d.grup || '').toLowerCase().includes(q) ||
        (d.idn || '').toLowerCase().includes(q) ||
        (d.tr || '').toLowerCase().includes(q) ||
        inTags
      );
    });
  }, [doas, favSet, query, selectedGroup]);

  const handleCopy = async (e, item) => {
    e.stopPropagation();
    const text = [item.nama, item.ar, item.tr, item.idn, item.tentang].filter(Boolean).join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      toast(`"${item.nama}" disalin.`, 'success');
    } catch {
      toast('Tidak dapat menyalin teks di perangkat ini.', 'info');
    }
  };

  return (
    <div className="space-y-3">
      {/* Search & Font control */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari doa (tidur, makan, safar, sakit...)"
            className="w-full min-h-[42px] pl-10 pr-3 rounded-xl bg-white dark:bg-dark-card border border-slate-200 dark:border-dark-border text-xs focus:outline-none focus:ring-2 focus:ring-teal-deep/40"
          />
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setFontSize((v) => Math.max(18, v - 2))}
            className="min-w-[36px] min-h-[42px] rounded-xl bg-white dark:bg-dark-card border border-slate-200 dark:border-dark-border text-[11px] font-extrabold"
            aria-label="Perkecil huruf Arab"
          >
            A-
          </button>
          <button
            type="button"
            onClick={() => setFontSize((v) => Math.min(36, v + 2))}
            className="min-w-[36px] min-h-[42px] rounded-xl bg-white dark:bg-dark-card border border-slate-200 dark:border-dark-border text-xs font-extrabold"
            aria-label="Perbesar huruf Arab"
          >
            A+
          </button>
        </div>
      </div>

      {/* Category Filter Pills */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {groups.map((g) => {
          const active = selectedGroup === g;
          const label = g === 'Favorit' ? `Favorit (${favSet.size})` : g;
          return (
            <button
              key={g}
              type="button"
              onClick={() => setSelectedGroup(g)}
              className={`min-h-[34px] px-3 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 border transition-colors ${
                active
                  ? 'bg-teal-deep text-white border-teal-deep'
                  : 'bg-white dark:bg-dark-card text-slate-600 dark:text-slate-300 border-slate-200 dark:border-dark-border'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {doaOfflineFallback && (
        <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center gap-2 text-[11px] text-amber-900 dark:text-amber-200">
          <WifiOff className="w-3.5 h-3.5 shrink-0" /> Dibuka dari cache offline perangkat.
        </div>
      )}

      {/* List */}
      {loadingDoas && doas.length === 0 ? (
        <Card className="p-8 text-center space-y-2">
          <Loader2 className="w-6 h-6 animate-spin text-teal-deep mx-auto" />
          <p className="text-xs text-slate-500">Memuat doa harian resmi...</p>
        </Card>
      ) : filtered.length === 0 ? (
        <Card className="p-6 text-center space-y-1">
          <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
            {selectedGroup === 'Favorit' ? 'Belum ada doa favorit' : 'Doa tidak ditemukan'}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {selectedGroup === 'Favorit'
              ? 'Ketuk ikon bintang pada doa untuk menyimpannya di daftar favorit pribadi.'
              : 'Coba kata kunci lain atau pilih kategori "Semua".'}
          </p>
        </Card>
      ) : (
        <div className="space-y-2">
          {filtered.map((d) => {
            const isFav = favSet.has(Number(d.id));
            const open = expandedId === d.id;
            return (
              <Card key={d.id} className="overflow-hidden">
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setExpandedId(open ? null : d.id)}
                  onKeyDown={(e) => e.key === 'Enter' && setExpandedId(open ? null : d.id)}
                  className="p-3.5 flex items-start justify-between gap-2 cursor-pointer"
                >
                  <div className="min-w-0 space-y-1 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                        {d.nama}
                      </h3>
                    </div>
                    {d.grup && <Badge tone="sage">{d.grup}</Badge>}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(d.id);
                      }}
                      className={`min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center ${
                        isFav ? 'text-amber-500 bg-amber-50 dark:bg-amber-950/40' : 'text-slate-400'
                      }`}
                      aria-label={isFav ? 'Hapus favorit' : 'Simpan favorit'}
                    >
                      <Star className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                    </button>
                    {open ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                  </div>
                </div>

                {open && (
                  <div className="px-4 pb-4 pt-2 border-t border-slate-100 dark:border-dark-border space-y-3">
                    <p
                      dir="rtl"
                      lang="ar"
                      className="font-arabic text-right text-slate-900 dark:text-slate-50 break-words"
                      style={{ fontSize: `${fontSize}px`, lineHeight: 2.1 }}
                    >
                      {d.ar}
                    </p>
                    {d.tr && (
                      <p className="text-xs italic text-teal-deep dark:text-teal-300 leading-relaxed">
                        {d.tr}
                      </p>
                    )}
                    {d.idn && (
                      <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                        {d.idn}
                      </p>
                    )}
                    {d.tentang && (
                      <div className="p-2.5 rounded-xl bg-cream/80 dark:bg-dark-bg text-[10px] text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed">
                        <strong className="text-teal-deep dark:text-teal-300">Sumber &amp; Keterangan:</strong>
                        {'\n'}
                        {d.tentang}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={(e) => handleCopy(e, d)}
                      className="min-h-[36px] px-3 rounded-xl bg-teal-soft/70 dark:bg-teal-deep/35 text-teal-deep dark:text-teal-200 text-[11px] font-bold flex items-center gap-1.5"
                    >
                      <Copy className="w-3.5 h-3.5" /> Salin Doa
                    </button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Official Source Attribution */}
      <Card className="p-3 bg-cream/80 dark:bg-dark-card/60 border-dashed text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
        <strong>Sumber resmi ({doas.length} doa):</strong> {doaSource || DEFAULT_DOA_SOURCE}. Teks Arab, transliterasi, terjemahan, dan rujukan hadits ditampilkan verbatim tanpa perubahan atau pembuatan oleh AI.
      </Card>
    </div>
  );
}
