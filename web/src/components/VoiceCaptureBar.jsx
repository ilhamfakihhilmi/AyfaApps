import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, Mic, MicOff, RotateCcw, Sparkles } from 'lucide-react';
import { createSpeechSession, isSpeechRecognitionSupported } from '../lib/voiceTx';
import { Button } from './UI';

function voiceBadgeLabel(aiMeta) {
  if (!aiMeta) return '';
  if (aiMeta.extractionSource === 'gemini') {
    const m = String(aiMeta.extractionModel || '').toLowerCase();
    if (m.includes('pro')) return 'Gemini Pro';
    if (m.includes('flash')) return 'Gemini Flash';
    return 'Gemini AI';
  }
  return 'Parser Lokal';
}

export function VoiceCaptureBar({ open, autoStart = false, exampleHint = '', busy = false, aiMeta = null, onTranscript }) {
  const speechSupported = isSpeechRecognitionSupported();
  const speechRef = useRef(null);
  const startedRef = useRef(false);

  const [listening, setListening] = useState(false);
  const [liveText, setLiveText] = useState('');
  const [appliedText, setAppliedText] = useState('');
  const [manualText, setManualText] = useState('');

  const stopSpeech = useCallback(() => {
    speechRef.current?.abort();
    speechRef.current = null;
    setListening(false);
  }, []);

  const submitTranscript = useCallback(
    (raw) => {
      const txt = String(raw || '').trim();
      if (!txt) return;
      setAppliedText(txt);
      setLiveText(txt);
      onTranscript?.(txt);
    },
    [onTranscript]
  );

  const startListening = useCallback(() => {
    setAppliedText('');
    setLiveText('');
    if (!speechSupported) return;
    stopSpeech();
    const session = createSpeechSession({
      lang: 'id-ID',
      onInterim: (txt) => setLiveText(txt),
      onFinal: (txt) => submitTranscript(txt),
      onError: () => setListening(false),
      onEnd: () => {
        setListening(false);
        speechRef.current = null;
      },
    });
    if (!session) return;
    speechRef.current = session;
    try {
      session.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  }, [speechSupported, stopSpeech, submitTranscript]);

  useEffect(() => {
    if (!open) {
      stopSpeech();
      startedRef.current = false;
      setLiveText('');
      setAppliedText('');
      setManualText('');
      return undefined;
    }
    if (autoStart && !startedRef.current) {
      startedRef.current = true;
      const t = setTimeout(() => startListening(), 220);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [open, autoStart, startListening, stopSpeech]);

  useEffect(() => () => stopSpeech(), [stopSpeech]);

  if (!speechSupported) {
    return (
      <div className="mb-3 rounded-2xl border border-teal-deep/20 bg-teal-soft/60 dark:bg-teal-deep/25 p-3 space-y-2">
        <p className="text-[11px] text-slate-700 dark:text-slate-200 leading-snug">
          Gunakan tombol <strong>mikrofon di keyboard HP</strong> pada kolom ini untuk isi otomatis:
        </p>
        <div className="flex gap-2">
          <input
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
            placeholder={exampleHint || 'Ucapkan / ketik detail...'}
            className="flex-1 min-h-[40px] px-3 rounded-xl bg-white dark:bg-dark-bg border border-slate-200 dark:border-dark-border text-xs"
          />
          <Button type="button" onClick={() => submitTranscript(manualText)} className="text-xs px-3 min-h-[40px]">
            Isi Form
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`mb-3 rounded-2xl border p-3 transition-colors ${
        listening
          ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-300 dark:border-rose-800'
          : appliedText
            ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800'
            : 'bg-teal-soft/60 dark:bg-teal-deep/25 border-teal-deep/20'
      }`}
    >
      {listening ? (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <span className="inline-flex items-end gap-[2px] h-4" aria-hidden="true">
                <span className="ayfa-eq-bar h-3 bg-rose-500" />
                <span className="ayfa-eq-bar h-4 bg-rose-500" />
                <span className="ayfa-eq-bar h-2.5 bg-coral" />
                <span className="ayfa-eq-bar h-4 bg-rose-500" />
                <span className="ayfa-eq-bar h-3 bg-rose-400" />
              </span>
              Mendengarkan (Bahasa Indonesia)...
            </p>
            <button
              type="button"
              onClick={() => speechRef.current?.stop()}
              className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-rose-600 text-white flex items-center gap-1"
            >
              <MicOff className="w-3 h-3" /> Selesai
            </button>
          </div>
          <p className="text-xs text-slate-700 dark:text-slate-200 italic min-h-[18px]">
            {liveText ? `"${liveText}"` : exampleHint}
          </p>
        </div>
      ) : busy ? (
        <div className="flex items-center gap-2.5 py-0.5">
          <span className="inline-flex items-end gap-[2px] h-4 shrink-0" aria-hidden="true">
            <span className="ayfa-eq-bar h-2.5 bg-teal-deep dark:bg-teal-300" />
            <span className="ayfa-eq-bar h-4 bg-teal-mid dark:bg-teal-200" />
            <span className="ayfa-eq-bar h-3 bg-coral" />
            <span className="ayfa-eq-bar h-4 bg-teal-mid dark:bg-teal-200" />
            <span className="ayfa-eq-bar h-2.5 bg-teal-deep dark:bg-teal-300" />
          </span>
          <span className="text-xs font-semibold text-teal-deep dark:text-teal-200">
            Gemini AI sedang menganalisis suara...
          </span>
          <Loader2 className="w-3.5 h-3.5 animate-spin text-coral ml-auto shrink-0" />
        </div>
      ) : appliedText ? (
        <div className="space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-200 flex items-start gap-1.5 leading-snug">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Suara terbaca: <strong>&ldquo;{appliedText}&rdquo;</strong> — periksa lalu simpan.
              </span>
            </p>
            <button
              type="button"
              onClick={startListening}
              className="shrink-0 text-[11px] font-bold px-2 py-1 rounded-lg bg-white dark:bg-dark-card border border-emerald-200 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" /> Ulangi
            </button>
          </div>
          {aiMeta && (
            <div className="flex flex-wrap items-center gap-1.5 pl-5">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  aiMeta.extractionSource === 'gemini'
                    ? 'bg-teal-deep text-white'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                <Sparkles className="w-2.5 h-2.5" />
                {voiceBadgeLabel(aiMeta)}
              </span>
              {aiMeta.reasoning && (
                <span className="text-[10px] text-emerald-900/80 dark:text-emerald-200/80 leading-tight">
                  {aiMeta.reasoning}
                </span>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] text-slate-700 dark:text-slate-200 truncate">{exampleHint || 'Isi form cepat pakai suara'}</p>
          <button
            type="button"
            onClick={startListening}
            className="shrink-0 text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-teal-deep text-white flex items-center gap-1"
          >
            <Mic className="w-3.5 h-3.5" /> Catat Suara
          </button>
        </div>
      )}
    </div>
  );
}
