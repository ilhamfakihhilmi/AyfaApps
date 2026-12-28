import { useMemo, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  CheckCircle2,
  CloudDownload,
  Loader2,
  PlayCircle,
  Search,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { useApp } from '../../app/AppContext';
import {
  JUZ_30_SURAH_NUMBERS,
  QURAN_JUZ_LIST,
  QURAN_SOURCE_ATTRIBUTION,
  getJuzMeta,
} from '../../lib/quranJuzData';
import { useQuranData } from './useQuranData';
import { QuranReaderView } from './QuranReaderView';
import { KhatamTogetherCard } from './KhatamTogetherCard';
import { Badge, Button, Card } from '../../components/UI';

const ALL_SURAH_NUMBERS = Array.from({ length: 114 }, (_, i) => i + 1);

export function QuranSection({ onReaderChange }) {
  const { familyId, toast } = useApp();
  const {
    surahs,
    surahSource,
    surahsOfflineFallback,
    loadingSurahs,
    quranState,
    updateState,
    toggleBookmark,
    setLastRead,
    offlineNumbers,
    downloadProgress,
    loadSurahDetail,
    downloadSurah,
    downloadBatch,
    cancelDownload,
    khatam,
    loadingKhatam,
    saveKhatam,
    toggleKhatamJuz,
  } = useQuranData();

  const [subTab, setSubTab] = useState('surah'); // 'surah' | 'juz' | 'bookmark' | 'khatam'
  const [query, setQuery] = useState('');
  const [readerTarget, setReaderTarget] = useState(null); // { surah, ayat }
  const [downloadingOne, setDownloadingOne] = useState(null);

  const openReader = (surah, ayat = 1) => {
    setReaderTarget({ surah: Number(surah), ayat: Number(ayat) || 1 });
    onReaderChange?.(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const closeReader = () => {
    setReaderTarget(null);
    onReaderChange?.(false);
  };

  const filteredSurahs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return surahs;
    return surahs.filter(
      (s) =>
        String(s.nomor) === q ||
        (s.namaLatin || '').toLowerCase().includes(q) ||
        (s.arti || '').toLowerCase().includes(q)
    );
  }, [query, surahs]);

  const surahNameByNum = useMemo(() => {
    const m = {};
    for (const s of surahs) m[s.nomor] = s.namaLatin;
    return m;
  }, [surahs]);

  if (readerTarget) {
    return (
      <QuranReaderView
        surahNumber={readerTarget.surah}
        initialAyat={readerTarget.ayat}
        surahs={surahs}
        quranState={quranState}
        offlineNumbers={offlineNumbers}
        loadSurahDetail={loadSurahDetail}
        downloadSurah={downloadSurah}
        updateState={updateState}
        toggleBookmark={toggleBookmark}
        setLastRead={setLastRead}
        onBack={closeReader}
        onNavigateSurah={(num, ayat = 1) => setReaderTarget({ surah: num, ayat })}
        toast={toast}
      />
    );
  }

  const handleDownloadSingle = async (e, nomor, namaLatin) => {
    e.stopPropagation();
    setDownloadingOne(nomor);
    try {
      await downloadSurah(nomor);
      toast(`${namaLatin} disimpan offline.`, 'success');
    } catch (err) {
      toast(err.message || 'Gagal mengunduh surah.', 'error');
    } finally {
      setDownloadingOne(null);
    }
  };

  const lastRead = quranState.lastRead;

  return (
    <div className="space-y-3">
      {/* Continue Reading Banner */}
      {lastRead && (
        <button
          type="button"
          onClick={() => openReader(lastRead.surah, lastRead.ayat)}
          className="w-full text-left rounded-2xl bg-gradient-to-r from-teal-deep to-[#196478] text-white p-3.5 shadow-soft flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <PlayCircle className="w-5 h-5 text-coral-soft" />
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-semibold text-white/75">Lanjutkan Bacaan</p>
              <p className="text-sm font-extrabold truncate">
                {lastRead.surahName || surahNameByNum[lastRead.surah] || `Surah ${lastRead.surah}`} • Ayat {lastRead.ayat}
              </p>
              {lastRead.juz ? (
                <p className="text-[10px] text-emerald-200">Juz {lastRead.juz}</p>
              ) : null}
            </div>
          </div>
          <span className="text-[11px] font-bold px-2.5 py-1.5 rounded-xl bg-coral text-white shrink-0">
            Lanjut
          </span>
        </button>
      )}

      {/* Sub-tabs */}
      <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-white dark:bg-dark-card border border-slate-200/70 dark:border-dark-border">
        {[
          { id: 'surah', label: 'Surah' },
          { id: 'juz', label: 'Juz' },
          { id: 'bookmark', label: `Simpan${quranState.bookmarks?.length ? ` (${quranState.bookmarks.length})` : ''}` },
          { id: 'khatam', label: 'Khatam' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`min-h-[38px] rounded-lg text-[11px] font-bold transition-colors truncate px-1 ${
              subTab === t.id ? 'bg-teal-deep text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Surah Tab */}
      {subTab === 'surah' && (
        <div className="space-y-2.5">
          {/* Offline Manager */}
          <Card className="p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  Baca Offline ({offlineNumbers.size}/114 Surah)
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  Simpan di perangkat agar bisa dibaca tanpa kuota
                </p>
              </div>
              {surahsOfflineFallback && <Badge tone="coral"><WifiOff className="w-3 h-3" /> Offline</Badge>}
            </div>

            {downloadProgress ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-bold text-teal-deep dark:text-teal-300">
                  <span>{downloadProgress.label} ({downloadProgress.done}/{downloadProgress.total})</span>
                  <button type="button" onClick={cancelDownload} className="text-coral flex items-center gap-0.5">
                    <X className="w-3 h-3" /> Batal
                  </button>
                </div>
                <div className="h-2 rounded-full bg-cream dark:bg-dark-bg overflow-hidden">
                  <div
                    className="h-full bg-teal-deep rounded-full transition-all"
                    style={{ width: `${Math.round((downloadProgress.done / Math.max(1, downloadProgress.total)) * 100)}%` }}
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="soft"
                  onClick={() => downloadBatch(JUZ_30_SURAH_NUMBERS, 'Mengunduh Juz 30')}
                  className="text-[11px] min-h-[38px]"
                >
                  <CloudDownload className="w-3.5 h-3.5" /> Unduh Juz 30
                </Button>
                <Button
                  variant="soft"
                  onClick={() => downloadBatch(ALL_SURAH_NUMBERS, 'Mengunduh 114 Surah')}
                  className="text-[11px] min-h-[38px]"
                >
                  <CloudDownload className="w-3.5 h-3.5" /> Unduh Semua
                </Button>
              </div>
            )}
          </Card>

          {/* Search */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari surah (mis. Yasin, Al-Kahf, 36)..."
              className="w-full min-h-[42px] pl-10 pr-3 rounded-xl bg-white dark:bg-dark-card border border-slate-200 dark:border-dark-border text-xs focus:outline-none focus:ring-2 focus:ring-teal-deep/40"
            />
          </div>

          {loadingSurahs && surahs.length === 0 ? (
            <Card className="p-8 text-center space-y-2">
              <Loader2 className="w-6 h-6 animate-spin text-teal-deep mx-auto" />
              <p className="text-xs text-slate-500">Memuat 114 surah Kemenag RI...</p>
            </Card>
          ) : (
            <Card className="divide-y divide-slate-100 dark:divide-dark-border overflow-hidden">
              {filteredSurahs.length === 0 ? (
                <p className="p-5 text-xs text-slate-500 text-center">Surah tidak ditemukan.</p>
              ) : (
                filteredSurahs.map((s) => {
                  const saved = offlineNumbers.has(s.nomor);
                  return (
                    <div
                      key={s.nomor}
                      role="button"
                      tabIndex={0}
                      onClick={() => openReader(s.nomor, 1)}
                      onKeyDown={(e) => e.key === 'Enter' && openReader(s.nomor, 1)}
                      className="px-3.5 py-3 flex items-center justify-between gap-2.5 hover:bg-cream/60 dark:hover:bg-dark-bg/60 cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-9 h-9 rounded-xl bg-teal-soft/75 dark:bg-teal-deep/35 text-teal-deep dark:text-teal-200 text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                          {s.nomor}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                            {s.namaLatin}
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {s.arti} • {s.jumlahAyat} ayat • {s.tempatTurun}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span dir="rtl" className="font-arabic text-lg text-teal-deep dark:text-teal-200">
                          {s.nama}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => handleDownloadSingle(e, s.nomor, s.namaLatin)}
                          disabled={downloadingOne === s.nomor}
                          className={`min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center ${
                            saved
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-400 hover:text-teal-deep'
                          }`}
                          aria-label={saved ? 'Tersimpan offline' : `Unduh ${s.namaLatin}`}
                        >
                          {downloadingOne === s.nomor ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : saved ? (
                            <CheckCircle2 className="w-4 h-4" />
                          ) : (
                            <CloudDownload className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </Card>
          )}
        </div>
      )}

      {/* Juz Tab */}
      {subTab === 'juz' && (
        <Card className="divide-y divide-slate-100 dark:divide-dark-border overflow-hidden">
          {QURAN_JUZ_LIST.map((j) => (
            <button
              key={j.juz}
              type="button"
              onClick={() => openReader(j.startSurah, j.startAyat)}
              className="w-full px-3.5 py-3 text-left flex items-center justify-between gap-3 hover:bg-cream/60 dark:hover:bg-dark-bg/60 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-teal-deep text-white text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                  {j.juz}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate">
                    Juz {j.juz} — {j.name}
                  </p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                    {surahNameByNum[j.startSurah] || `QS ${j.startSurah}`}:{j.startAyat} s/d{' '}
                    {surahNameByNum[j.endSurah] || `QS ${j.endSurah}`}:{j.endAyat}
                  </p>
                </div>
              </div>
              <BookOpen className="w-4 h-4 text-teal-deep dark:text-teal-300 shrink-0" />
            </button>
          ))}
        </Card>
      )}

      {/* Bookmark Tab */}
      {subTab === 'bookmark' && (
        <div className="space-y-2.5">
          {!quranState.bookmarks || quranState.bookmarks.length === 0 ? (
            <Card className="p-6 text-center space-y-2">
              <Bookmark className="w-6 h-6 text-coral mx-auto" />
              <p className="text-xs font-bold text-slate-800 dark:text-slate-100">Belum ada bookmark ayat</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Ketuk ikon bookmark saat membaca surah untuk menyimpan ayat favorit.
              </p>
            </Card>
          ) : (
            <Card className="divide-y divide-slate-100 dark:divide-dark-border overflow-hidden">
              {quranState.bookmarks.map((b) => (
                <div
                  key={`${b.surah}:${b.ayat}`}
                  className="px-3.5 py-3 flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => openReader(b.surah, b.ayat)}
                    className="flex-1 text-left min-w-0"
                  >
                    <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate">
                      {b.surahName || surahNameByNum[b.surah] || `Surah ${b.surah}`} • Ayat {b.ayat}
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      QS {b.surah}:{b.ayat}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleBookmark({ surah: b.surah, surahName: b.surahName, ayat: b.ayat })}
                    className="min-w-[36px] min-h-[36px] rounded-lg text-slate-400 hover:text-rose-500 flex items-center justify-center"
                    aria-label="Hapus bookmark"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </Card>
          )}
        </div>
      )}

      {/* Khatam Bersama Tab */}
      {subTab === 'khatam' && (
        <KhatamTogetherCard
          khatam={khatam}
          loading={loadingKhatam}
          familyId={familyId}
          saveKhatam={saveKhatam}
          toggleKhatamJuz={toggleKhatamJuz}
          onOpenJuz={(juzNum) => {
            const meta = getJuzMeta(juzNum);
            openReader(meta.startSurah, meta.startAyat);
          }}
          toast={toast}
        />
      )}

      {/* Source Attribution */}
      <Card className="p-3 bg-cream/80 dark:bg-dark-card/60 border-dashed text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
        <strong>Sumber resmi:</strong> {surahSource || QURAN_SOURCE_ATTRIBUTION}. Teks Al-Qur&apos;an ditampilkan verbatim tanpa diubah atau dibuat oleh AI.
      </Card>
    </div>
  );
}
