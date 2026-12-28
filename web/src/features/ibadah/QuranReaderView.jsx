import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CloudDownload,
  Loader2,
  Pause,
  Play,
  SlidersHorizontal,
  Square,
  WifiOff,
} from 'lucide-react';
import {
  QURAN_RECITERS,
  QURAN_SOURCE_ATTRIBUTION,
  getJuzForVerse,
} from '../../lib/quranJuzData';
import { Badge, Button, Card } from '../../components/UI';
import { Select } from '../../components/FormFields';

const BASMALAH_TEXT = 'بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحِيْمِ';

export function QuranReaderView({
  surahNumber,
  initialAyat = 1,
  surahs = [],
  quranState,
  offlineNumbers,
  loadSurahDetail,
  downloadSurah,
  updateState,
  toggleBookmark,
  setLastRead,
  onBack,
  onNavigateSurah,
  toast,
}) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [savingOffline, setSavingOffline] = useState(false);
  const [playingAyat, setPlayingAyat] = useState(null);
  const [audioLoading, setAudioLoading] = useState(false);
  const audioRef = useRef(null);
  const autoNextRef = useRef(quranState.autoNextAudio);
  const reciterRef = useRef(quranState.reciterId);

  useEffect(() => {
    autoNextRef.current = quranState.autoNextAudio;
    reciterRef.current = quranState.reciterId;
  }, [quranState.autoNextAudio, quranState.reciterId]);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.oncanplay = null;
      audioRef.current.src = '';
      audioRef.current = null;
    }
    setPlayingAyat(null);
    setAudioLoading(false);
  }, []);

  useEffect(() => () => stopAudio(), [stopAudio]);

  useEffect(() => {
    let active = true;
    stopAudio();
    setLoading(true);
    setError('');
    setDetail(null);
    loadSurahDetail(surahNumber)
      .then((res) => {
        if (!active) return;
        setDetail(res);
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || 'Gagal memuat surah. Pastikan terhubung internet atau sudah disimpan offline.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [surahNumber, loadSurahDetail, stopAudio]);

  // Scroll to target ayat once loaded
  useEffect(() => {
    if (!detail || !initialAyat || initialAyat <= 1) return;
    const id = setTimeout(() => {
      const el = document.getElementById(`quran-ayat-${initialAyat}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 180);
    return () => clearTimeout(id);
  }, [detail, initialAyat]);

  const bookmarkKeys = useMemo(() => {
    const s = new Set();
    for (const b of quranState.bookmarks || []) {
      s.add(`${b.surah}:${b.ayat}`);
    }
    return s;
  }, [quranState.bookmarks]);

  const playVerse = useCallback(
    (ayatObj) => {
      if (!ayatObj) return;
      if (playingAyat === ayatObj.nomorAyat) {
        stopAudio();
        return;
      }
      const audioMap = ayatObj.audio || {};
      const preferred = reciterRef.current || '05';
      const url = audioMap[preferred] || audioMap['05'] || Object.values(audioMap)[0];
      if (!url) {
        toast('Audio untuk ayat ini tidak tersedia.', 'info');
        return;
      }
      stopAudio();
      const audio = new Audio(url);
      audioRef.current = audio;
      setPlayingAyat(ayatObj.nomorAyat);
      setAudioLoading(true);

      const el = document.getElementById(`quran-ayat-${ayatObj.nomorAyat}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });

      audio.oncanplay = () => setAudioLoading(false);
      audio.onerror = () => {
        setAudioLoading(false);
        setPlayingAyat(null);
        toast('Audio gagal diputar (periksa koneksi internet).', 'error');
      };
      audio.onended = () => {
        if (!autoNextRef.current || !detail?.ayat) {
          setPlayingAyat(null);
          return;
        }
        const idx = detail.ayat.findIndex((a) => a.nomorAyat === ayatObj.nomorAyat);
        const next = idx >= 0 ? detail.ayat[idx + 1] : null;
        if (next) {
          playVerse(next);
        } else {
          setPlayingAyat(null);
        }
      };
      audio.play().catch(() => {
        setAudioLoading(false);
        setPlayingAyat(null);
        toast('Browser menahan pemutaran audio. Ketuk tombol putar sekali lagi.', 'info');
      });
    },
    [detail, playingAyat, stopAudio, toast]
  );

  const handleDownloadOffline = async () => {
    setSavingOffline(true);
    try {
      await downloadSurah(surahNumber);
      toast(`${detail?.namaLatin || `Surah ${surahNumber}`} tersimpan offline.`, 'success');
    } catch (err) {
      toast(err.message || 'Gagal menyimpan surah offline.', 'error');
    } finally {
      setSavingOffline(false);
    }
  };

  const isSavedOffline = offlineNumbers.has(Number(surahNumber));
  const prevSurah = surahs.find((s) => s.nomor === surahNumber - 1);
  const nextSurah = surahs.find((s) => s.nomor === surahNumber + 1);
  const fontSize = quranState.fontSize || 28;

  return (
    <div className="space-y-3 pb-20">
      {/* Sticky Reader Header */}
      <div className="sticky top-0 z-20 -mx-1 px-2 py-2 bg-cream/95 dark:bg-dark-bg/95 backdrop-blur-md border-b border-slate-200/70 dark:border-dark-border flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            stopAudio();
            onBack();
          }}
          className="min-w-[40px] min-h-[40px] rounded-xl bg-white dark:bg-dark-card border border-slate-200/80 dark:border-dark-border flex items-center justify-center text-slate-700 dark:text-slate-200 shrink-0"
          aria-label="Kembali ke daftar surah"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>

        <div className="text-center min-w-0 flex-1">
          <div className="flex items-center justify-center gap-1.5">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
              {detail?.namaLatin || `Surah ${surahNumber}`}
            </h2>
            {detail?.nama && (
              <span className="font-arabic text-base text-teal-deep dark:text-teal-300 leading-none">
                {detail.nama}
              </span>
            )}
          </div>
          {detail && (
            <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
              {detail.arti} • {detail.jumlahAyat} ayat • {detail.tempatTurun}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleDownloadOffline}
            disabled={savingOffline}
            className={`min-w-[38px] min-h-[38px] rounded-xl border flex items-center justify-center ${
              isSavedOffline
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                : 'bg-white dark:bg-dark-card border-slate-200/80 dark:border-dark-border text-slate-600 dark:text-slate-300'
            }`}
            title={isSavedOffline ? 'Tersimpan offline' : 'Simpan offline'}
            aria-label={isSavedOffline ? 'Tersimpan offline' : 'Simpan offline'}
          >
            {savingOffline ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : isSavedOffline ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <CloudDownload className="w-4 h-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            className={`min-w-[38px] min-h-[38px] rounded-xl border flex items-center justify-center ${
              showSettings
                ? 'bg-teal-deep text-white border-teal-deep'
                : 'bg-white dark:bg-dark-card border-slate-200/80 dark:border-dark-border text-slate-700 dark:text-slate-200'
            }`}
            aria-label="Pengaturan tampilan bacaan"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Collapsible Settings Bar */}
      {showSettings && (
        <Card className="p-3.5 space-y-3 border-teal-deep/25">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              Ukuran Huruf Arab ({fontSize}px)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => updateState({ fontSize: Math.max(18, fontSize - 2) })}
                className="min-w-[40px] min-h-[36px] rounded-lg bg-cream dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-xs font-extrabold"
              >
                A-
              </button>
              <button
                type="button"
                onClick={() => updateState({ fontSize: Math.min(42, fontSize + 2) })}
                className="min-w-[40px] min-h-[36px] rounded-lg bg-cream dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-sm font-extrabold"
              >
                A+
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {[
              { key: 'showLatin', label: 'Latin' },
              { key: 'showTranslation', label: 'Terjemahan' },
              { key: 'autoNextAudio', label: 'Auto-lanjut' },
            ].map((opt) => {
              const active = Boolean(quranState[opt.key]);
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => updateState({ [opt.key]: !active })}
                  className={`min-h-[36px] rounded-lg text-[11px] font-bold border transition-colors ${
                    active
                      ? 'bg-teal-deep text-white border-teal-deep'
                      : 'bg-cream dark:bg-dark-bg text-slate-600 dark:text-slate-300 border-slate-200 dark:border-dark-border'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <Select
            label="Qari (Audio per Ayat)"
            value={quranState.reciterId || '05'}
            onChange={(e) => updateState({ reciterId: e.target.value })}
            options={QURAN_RECITERS.map((r) => ({ value: r.id, label: r.name }))}
          />
        </Card>
      )}

      {/* Offline badge */}
      {detail?.fromOffline && (
        <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center gap-2 text-[11px] text-amber-900 dark:text-amber-200">
          <WifiOff className="w-3.5 h-3.5 shrink-0" /> Dibuka dari penyimpanan offline perangkat.
        </div>
      )}

      {/* Loading / Error */}
      {loading && (
        <Card className="p-8 text-center space-y-2">
          <Loader2 className="w-6 h-6 animate-spin text-teal-deep dark:text-teal-300 mx-auto" />
          <p className="text-xs text-slate-500 dark:text-slate-400">Memuat teks resmi Al-Qur&apos;an...</p>
        </Card>
      )}

      {!loading && error && (
        <Card className="p-5 text-center space-y-3 border-coral/40">
          <p className="text-xs text-slate-700 dark:text-slate-200">{error}</p>
          <Button variant="soft" onClick={onBack} className="text-xs min-h-[38px]">
            Kembali
          </Button>
        </Card>
      )}

      {/* Basmalah */}
      {!loading && detail && detail.nomor !== 1 && detail.nomor !== 9 && (
        <Card className="py-4 px-3 text-center bg-teal-soft/45 dark:bg-teal-deep/20 border-teal-deep/15">
          <p dir="rtl" className="font-arabic text-2xl sm:text-3xl text-teal-deep dark:text-teal-200 leading-loose">
            {BASMALAH_TEXT}
          </p>
        </Card>
      )}

      {/* Verses */}
      {!loading && detail && (
        <div className="space-y-2.5">
          {detail.ayat.map((a) => {
            const juz = getJuzForVerse(detail.nomor, a.nomorAyat);
            const isBookmarked = bookmarkKeys.has(`${detail.nomor}:${a.nomorAyat}`);
            const isLastRead =
              quranState.lastRead?.surah === detail.nomor && quranState.lastRead?.ayat === a.nomorAyat;
            const isPlaying = playingAyat === a.nomorAyat;
            return (
              <Card
                key={a.nomorAyat}
                id={`quran-ayat-${a.nomorAyat}`}
                className={`p-4 space-y-3 transition-colors ${
                  isPlaying
                    ? 'ring-2 ring-coral border-coral/60 bg-coral-soft/20 dark:bg-coral/10'
                    : isLastRead
                      ? 'ring-1 ring-teal-deep/50 bg-teal-soft/30 dark:bg-teal-deep/20'
                      : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-dark-border">
                  <div className="flex items-center gap-1.5">
                    <span className="min-w-[30px] h-7 px-2 rounded-lg bg-teal-deep text-white text-[11px] font-extrabold inline-flex items-center justify-center tabular-nums">
                      {a.nomorAyat}
                    </span>
                    <Badge tone="sage">Juz {juz}</Badge>
                    {isLastRead && <Badge tone="teal">Terakhir dibaca</Badge>}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => playVerse(a)}
                      className={`min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center transition-colors ${
                        isPlaying
                          ? 'bg-coral text-white'
                          : 'bg-cream dark:bg-dark-bg text-teal-deep dark:text-teal-200'
                      }`}
                      aria-label={isPlaying ? `Hentikan ayat ${a.nomorAyat}` : `Putar ayat ${a.nomorAyat}`}
                    >
                      {isPlaying ? (
                        audioLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Pause className="w-4 h-4" />
                      ) : (
                        <Play className="w-4 h-4" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        toggleBookmark({
                          surah: detail.nomor,
                          surahName: detail.namaLatin,
                          ayat: a.nomorAyat,
                        })
                      }
                      className={`min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center transition-colors ${
                        isBookmarked
                          ? 'bg-coral/15 text-coral'
                          : 'bg-cream dark:bg-dark-bg text-slate-500 dark:text-slate-400'
                      }`}
                      aria-label={isBookmarked ? 'Hapus bookmark' : 'Simpan bookmark'}
                    >
                      {isBookmarked ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setLastRead({
                          surah: detail.nomor,
                          surahName: detail.namaLatin,
                          ayat: a.nomorAyat,
                          juz,
                        })
                      }
                      className={`min-h-[36px] px-2.5 rounded-lg text-[10px] font-bold transition-colors ${
                        isLastRead
                          ? 'bg-teal-deep text-white'
                          : 'bg-cream dark:bg-dark-bg text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Tandai
                    </button>
                  </div>
                </div>

                <p
                  dir="rtl"
                  lang="ar"
                  className="font-arabic text-right text-slate-900 dark:text-slate-50 break-words"
                  style={{ fontSize: `${fontSize}px`, lineHeight: 2.15 }}
                >
                  {a.teksArab}
                </p>

                {quranState.showLatin && (
                  <p className="text-xs italic text-teal-deep dark:text-teal-300 leading-relaxed">
                    {a.teksLatin}
                  </p>
                )}

                {quranState.showTranslation && (
                  <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                    {a.teksIndonesia}
                  </p>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Prev / Next Surah */}
      {!loading && detail && (
        <div className="grid grid-cols-2 gap-2 pt-2">
          <Button
            variant="soft"
            disabled={!prevSurah}
            onClick={() => prevSurah && onNavigateSurah(prevSurah.nomor, 1)}
            className="text-xs min-h-[44px] justify-start"
          >
            <ChevronLeft className="w-4 h-4 shrink-0" />
            <span className="truncate">{prevSurah ? prevSurah.namaLatin : 'Awal'}</span>
          </Button>
          <Button
            variant="soft"
            disabled={!nextSurah}
            onClick={() => nextSurah && onNavigateSurah(nextSurah.nomor, 1)}
            className="text-xs min-h-[44px] justify-end"
          >
            <span className="truncate">{nextSurah ? nextSurah.namaLatin : 'Akhir'}</span>
            <ChevronRight className="w-4 h-4 shrink-0" />
          </Button>
        </div>
      )}

      {/* Official Source Attribution */}
      <Card className="p-3 bg-cream/80 dark:bg-dark-card/60 border-dashed text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
        <strong>Sumber resmi:</strong> {detail?.source || QURAN_SOURCE_ATTRIBUTION}. Teks Arab, transliterasi, dan terjemahan ditampilkan apa adanya tanpa perubahan atau pembuatan oleh AI.
      </Card>

      {/* Floating Audio Bar */}
      {playingAyat !== null && (
        <div className="fixed left-3 right-3 bottom-20 z-30 max-w-md mx-auto rounded-2xl bg-teal-deep text-white px-4 py-3 shadow-xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex items-end gap-0.5 h-4 shrink-0" aria-hidden="true">
              <span className="ayfa-eq-bar bg-coral h-full" />
              <span className="ayfa-eq-bar bg-coral-soft h-full" />
              <span className="ayfa-eq-bar bg-emerald-300 h-full" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold truncate">
                {detail?.namaLatin || `Surah ${surahNumber}`} • Ayat {playingAyat}
              </p>
              <p className="text-[10px] text-white/75 truncate">
                {QURAN_RECITERS.find((r) => r.id === (quranState.reciterId || '05'))?.name || 'Misyari Rasyid'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={stopAudio}
            className="min-h-[36px] px-3 rounded-xl bg-coral text-white text-[11px] font-bold flex items-center gap-1 shrink-0"
          >
            <Square className="w-3 h-3" /> Stop
          </button>
        </div>
      )}
    </div>
  );
}
