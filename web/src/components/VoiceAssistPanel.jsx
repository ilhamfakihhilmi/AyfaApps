import { AlertCircle, Loader2, Mic, RotateCcw, Sparkles, Square, X } from 'lucide-react';
import {
  detectVoicePlatform,
  getVoicePermissionGuide,
  isMediaRecorderSupported,
} from '../lib/voiceAssist';
import { Button } from './UI';

function formatSecs(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function VoiceAssistPanel({ voice, exampleHint = '', compact = false }) {
  if (!voice) return null;
  const { phase } = voice;

  if (phase === 'preprompt') {
    return (
      <div className="rounded-2xl border border-teal-deep/25 bg-teal-soft/75 dark:bg-teal-deep/30 p-3.5 space-y-2.5">
        <div className="flex items-start gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-teal-deep text-white flex items-center justify-center shrink-0">
            <Mic className="w-4 h-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
              Izinkan Mikrofon untuk Catat Suara?
            </p>
            <p className="text-[11px] text-slate-700 dark:text-slate-200 leading-snug mt-0.5">
              Setelah kamu ketuk <strong>Lanjut & Izinkan</strong>, HP akan menampilkan popup izin mikrofon.
              Kalau belum siap, pilih <strong>Nanti Saja</strong> agar izin tidak terblokir.
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="soft"
            onClick={voice.dismissPrePrompt}
            className="flex-1 min-h-[44px] text-xs"
          >
            Nanti Saja
          </Button>
          <Button
            type="button"
            onClick={voice.confirmPrePrompt}
            className="flex-1 min-h-[44px] text-xs"
          >
            <Mic className="w-4 h-4" /> Lanjut & Izinkan
          </Button>
        </div>
      </div>
    );
  }

  if (phase === 'recording') {
    return (
      <div className="rounded-2xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/35 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2 min-w-0">
            <span className="inline-flex items-end gap-[2px] h-4 shrink-0" aria-hidden="true">
              <span className="ayfa-eq-bar h-3 bg-rose-500" />
              <span className="ayfa-eq-bar h-4 bg-rose-500" />
              <span className="ayfa-eq-bar h-2.5 bg-coral" />
              <span className="ayfa-eq-bar h-4 bg-rose-500" />
              <span className="ayfa-eq-bar h-3 bg-rose-400" />
            </span>
            <span className="truncate">Merekam audio • {formatSecs(voice.recordSeconds)}</span>
          </p>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={voice.cancel}
              aria-label="Batalkan rekaman"
              className="min-w-[36px] min-h-[36px] rounded-xl bg-white/80 dark:bg-dark-card text-slate-600 dark:text-slate-300 flex items-center justify-center border border-slate-200 dark:border-dark-border"
            >
              <X className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={voice.stop}
              className="min-h-[36px] px-3 rounded-xl bg-rose-600 text-white text-[11px] font-bold flex items-center gap-1"
            >
              <Square className="w-3 h-3 fill-current" /> Selesai
            </button>
          </div>
        </div>
        {!compact && (
          <p className="text-[11px] text-slate-700 dark:text-slate-200 leading-snug">
            Audio akan dikirim ke <strong>Gemini AI</strong> untuk diubah menjadi teks akurat. {exampleHint}
          </p>
        )}
      </div>
    );
  }

  if (phase === 'transcribing') {
    return (
      <div className="rounded-2xl border border-teal-deep/20 bg-teal-soft/60 dark:bg-teal-deep/25 p-3 flex items-center gap-2.5">
        <span className="inline-flex items-end gap-[2px] h-4 shrink-0" aria-hidden="true">
          <span className="ayfa-eq-bar h-2.5 bg-teal-deep dark:bg-teal-300" />
          <span className="ayfa-eq-bar h-4 bg-teal-mid dark:bg-teal-200" />
          <span className="ayfa-eq-bar h-3 bg-coral" />
          <span className="ayfa-eq-bar h-4 bg-teal-mid dark:bg-teal-200" />
          <span className="ayfa-eq-bar h-2.5 bg-teal-deep dark:bg-teal-300" />
        </span>
        <span className="text-xs font-semibold text-teal-deep dark:text-teal-200 truncate">
          Gemini AI sedang menulis ucapan Anda...
        </span>
        <Loader2 className="w-4 h-4 animate-spin text-coral ml-auto shrink-0" />
      </div>
    );
  }

  if (phase === 'fallback-choice') {
    return (
      <div className="rounded-2xl border border-amber-300/80 dark:border-amber-700/70 bg-amber-50/90 dark:bg-amber-950/30 p-3.5 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-coral shrink-0" />
              Gunakan Rekam Audio Gemini AI
            </p>
            <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-snug mt-0.5">
              Dikte bawaan browser tidak aktif di perangkat ini (umum terjadi di iPhone Home Screen). Kamu tetap bisa bicara langsung lewat <strong>Gemini AI</strong> tanpa ubah Pengaturan HP:
            </p>
          </div>
          <button
            type="button"
            onClick={voice.cancel}
            aria-label="Tutup panel suara"
            className="min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-black/5 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {voice.canRecordAudio && (
          <Button
            type="button"
            onClick={voice.startAudioRecording}
            className="w-full min-h-[44px] text-xs"
          >
            <Mic className="w-4 h-4" /> Rekam Audio ke Gemini AI
          </Button>
        )}
        <div className="flex gap-2">
          <input
            value={voice.manualText}
            onChange={(e) => voice.setManualText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                voice.submitManualText();
              }
            }}
            placeholder="Atau ketuk sini lalu tekan mic keyboard HP..."
            className="flex-1 min-h-[42px] px-3 rounded-xl bg-white dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-xs text-slate-900 dark:text-slate-100"
          />
          <Button
            type="button"
            variant="soft"
            onClick={() => voice.submitManualText()}
            disabled={!String(voice.manualText || '').trim()}
            className="min-h-[42px] px-3 text-xs shrink-0"
          >
            Proses
          </Button>
        </div>
      </div>
    );
  }

  if (phase === 'blocked') {
    const platform = detectVoicePlatform();
    const guide = getVoicePermissionGuide(platform, voice.blockedReason || 'mic-denied');
    return (
      <div className="rounded-2xl border border-rose-200 dark:border-rose-900/70 bg-rose-50/90 dark:bg-rose-950/30 p-3.5 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-rose-900 dark:text-rose-200">{guide.title}</p>
              <p className="text-[11px] text-rose-800/90 dark:text-rose-200/80 leading-snug mt-0.5">
                {guide.subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={voice.cancel}
            aria-label="Tutup panduan izin"
            className="min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center text-rose-700 dark:text-rose-300 hover:bg-rose-200/40 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-800 dark:text-slate-200 bg-white/80 dark:bg-dark-card rounded-xl p-2.5 border border-rose-200/60 dark:border-rose-900/50">
          {guide.steps.map((step, i) => (
            <li key={i} className="leading-snug">
              {step}
            </li>
          ))}
        </ol>

        <div className="flex flex-wrap gap-2">
          {guide.canRetryOsPrompt && (
            <Button
              type="button"
              onClick={voice.retryPermission}
              className="flex-1 min-h-[44px] text-xs"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Coba Minta Izin Lagi
            </Button>
          )}
          {isMediaRecorderSupported() && voice.canRecordAudio && (
            <Button
              type="button"
              variant="soft"
              onClick={voice.startAudioRecording}
              className="flex-1 min-h-[44px] text-xs"
            >
              <Mic className="w-3.5 h-3.5" /> Rekam Gemini AI
            </Button>
          )}
        </div>

        <div className="space-y-1">
          <p className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
            Cara tercepat tanpa ubah Pengaturan HP — ketuk kolom lalu tekan ikon mic keyboard:
          </p>
          <div className="flex gap-2">
            <input
              value={voice.manualText}
              onChange={(e) => voice.setManualText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  voice.submitManualText();
                }
              }}
              placeholder={exampleHint || 'Ucapkan lewat mic keyboard HP...'}
              className="flex-1 min-h-[42px] px-3 rounded-xl bg-white dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-xs text-slate-900 dark:text-slate-100"
            />
            <Button
              type="button"
              variant="soft"
              onClick={() => voice.submitManualText()}
              disabled={!String(voice.manualText || '').trim()}
              className="min-h-[42px] px-3 text-xs shrink-0"
            >
              Proses
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
